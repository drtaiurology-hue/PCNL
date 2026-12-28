"""Dựng đồ thị ONNX từ trọng số gốc TotalSegmentator 3 mm (Apache-2.0), không cần PyTorch.
Đầu ra là bản đồ nhãn uint8 theo nhóm cơ quan, nên trình duyệt không phải giữ 118 kênh xác suất.
Dùng: python export-model.py <thư mục chứa plans.json, dataset.json, checkpoint_final.pth> <ra.onnx> [--full] [--int8]"""
import sys, json, zipfile, pickle, collections
import numpy as np, onnx
from onnx import helper as H, numpy_helper as N, TensorProto as T

GROUPS = [
    ('spleen', ['spleen']), ('kidney_right', ['kidney_right', 'kidney_cyst_right']), ('kidney_left', ['kidney_left', 'kidney_cyst_left']),
    ('liver', ['liver']), ('gallbladder', ['gallbladder']), ('stomach', ['stomach']), ('small_bowel', ['small_bowel', 'duodenum']), ('colon', ['colon']),
    ('lung_right', ['lung_upper_lobe_right', 'lung_middle_lobe_right', 'lung_lower_lobe_right']), ('lung_left', ['lung_upper_lobe_left', 'lung_lower_lobe_left']),
    ('pancreas', ['pancreas']), ('vessels', ['aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein', 'iliac_artery_left', 'iliac_artery_right', 'iliac_vena_left', 'iliac_vena_right']),
    ('rib12_right', ['rib_right_12']), ('rib12_left', ['rib_left_12']), ('rib11_right', ['rib_right_11']), ('rib11_left', ['rib_left_11']),
    ('ribs', [f'rib_{s}_{i}' for s in ('left', 'right') for i in range(1, 11)]), ('hip_right', ['hip_right']), ('hip_left', ['hip_left']),
    ('lumbar', [f'vertebrae_L{i}' for i in range(1, 6)] + ['vertebrae_L6']), ('spine', [f'vertebrae_T{i}' for i in range(1, 13)] + [f'vertebrae_C{i}' for i in range(1, 8)] + ['sacrum', 'vertebrae_S1']),
    ('bladder', ['urinary_bladder']), ('psoas', ['iliopsoas_left', 'iliopsoas_right']), ('back_muscle', ['autochthon_left', 'autochthon_right']),
]
STORE = {'FloatStorage': np.float32, 'HalfStorage': np.float16, 'LongStorage': np.int64, 'IntStorage': np.int32, 'DoubleStorage': np.float64, 'BoolStorage': np.bool_}

def load(path):
    z = zipfile.ZipFile(path); root = z.namelist()[0].split('/')[0]; cache = {}
    def rebuild(st, off, size, stride, *a):
        s = st[off:]; return s[0] if not size else np.lib.stride_tricks.as_strided(s, size, [k * s.itemsize for k in stride]).copy()
    class U(pickle.Unpickler):  # chỉ dựng tensor; mọi lớp khác bị thay bằng vật rỗng
        def find_class(self, m, n):
            if m == 'torch' and n in STORE: return STORE[n]
            if m == 'torch._utils' and n == '_rebuild_tensor_v2': return rebuild
            if m == 'collections' and n == 'OrderedDict': return collections.OrderedDict
            return type(n, (), {'__new__': lambda c, *a, **k: object.__new__(c), '__init__': lambda s, *a, **k: None, '__setstate__': lambda s, st: None})
        def persistent_load(self, pid):
            k = pid[2]
            if k not in cache: cache[k] = np.frombuffer(z.read(f'{root}/data/{k}'), pid[1])
            return cache[k]
    return U(z.open(f'{root}/data.pkl')).load()['network_weights']

def main(src, out, full, int8):
    plans, ds, W = json.load(open(f'{src}/plans.json')), json.load(open(f'{src}/dataset.json')), load(f'{src}/checkpoint_final.pth')
    cfg = plans['configurations']['3d_fullres']; arch = cfg.get('architecture'); res = bool(arch) and 'Residual' in arch['network_class_name']
    a = arch['arch_kwargs'] if arch else dict(n_stages=5, strides=cfg['pool_op_kernel_sizes'], n_conv_per_stage=[2] * 5, n_conv_per_stage_decoder=[2] * 4)
    nodes, inits, used, c = [], [], set(), [0]
    def new(p='t'): c[0] += 1; return f'{p}{c[0]}'
    def op(t, ins, **k): o = new(); nodes.append(H.make_node(t, ins, [o], **k)); return o
    def const(v, name=None): name = name or new('c'); inits.append(N.from_array(v, name)); return name
    def weight(k):
        used.add(k); w = W[k].astype(np.float32)
        if not int8 or w.ndim < 4: return const(w, k)
        ax = 1 if 'transp' in k else 0; s = np.abs(w).max(axis=tuple(i for i in range(w.ndim) if i != ax)) / 127; s[s == 0] = 1
        q = np.round(w / s.reshape([-1 if i == ax else 1 for i in range(w.ndim)])).astype(np.int8)
        return op('DequantizeLinear', [const(q, k + '_q'), const(s.astype(np.float32), k + '_s')], axis=ax)
    def bias(k): return [weight(k)] if k in W else []
    def conv(x, k, stride=1):
        w = W[k + '.weight'].shape[2]; return op('Conv', [x, weight(k + '.weight'), *bias(k + '.bias')], kernel_shape=[w] * 3, strides=[stride] * 3, pads=[w // 2] * 6)
    norm = lambda x, k: op('InstanceNormalization', [x, weight(k + '.weight'), weight(k + '.bias')], epsilon=1e-5)
    act = lambda x: op('LeakyRelu', [x], alpha=0.01)
    cna = lambda x, k, s=1: act(norm(conv(x, k + '.conv', s), k + '.norm'))
    x, skips = 'image', []
    if res:
        x = cna(x, 'encoder.stem.convs.0')
        for i in range(a['n_stages']):
            for b in range(a['n_blocks_per_stage'][i]):
                k, s = f'encoder.stages.{i}.blocks.{b}', a['strides'][i][0] if b == 0 else 1
                y = cna(x, k + '.conv1', s); y = norm(conv(y, k + '.conv2.conv'), k + '.conv2.norm'); r = x
                if s > 1: r = op('AveragePool', [r], kernel_shape=[s] * 3, strides=[s] * 3)
                for j in (0, 1):
                    if f'{k}.skip.{j}.conv.weight' in W: r = norm(conv(r, f'{k}.skip.{j}.conv'), f'{k}.skip.{j}.norm')
                x = act(op('Add', [y, r]))
            skips.append(x)
    else:
        for i in range(a['n_stages']):
            for b in range(a['n_conv_per_stage'][i]): x = cna(x, f'encoder.stages.{i}.0.convs.{b}', a['strides'][i][0] if b == 0 else 1)
            skips.append(x)
    n = a['n_stages'] - 1
    for i in range(n):
        k = f'decoder.transpconvs.{i}'; s = a['strides'][n - i][0]
        x = op('ConvTranspose', [x, weight(k + '.weight'), *bias(k + '.bias')], kernel_shape=[s] * 3, strides=[s] * 3)
        x = op('Concat', [x, skips[n - 1 - i]], axis=1)
        for b in range(a['n_conv_per_stage_decoder'][i]): x = cna(x, f'decoder.stages.{i}.convs.{b}')
    k = f'decoder.seg_layers.{n - 1}'
    if full: x = conv(x, k); outs = 'logits'; nodes[-1].output[0] = outs; info = H.make_tensor_value_info(outs, T.FLOAT, [1, len(ds['labels']), None, None, None])
    else:
        # Lấy max logit trong từng nhóm rồi argmax giữa các nhóm: kết quả đúng bằng gộp nhãn sau argmax 118 lớp.
        L = ds['labels']; inv = {v: n for n, v in L.items()}; g_of = {}
        for gi, (_, names) in enumerate(GROUPS):
            for m in names:
                if m in L: g_of[L[m]] = gi + 1
        w, bi = W[k + '.weight'].astype(np.float32), W[k + '.bias'].astype(np.float32); used |= {k + '.weight', k + '.bias'}; parts = []
        for gi in range(len(GROUPS) + 1):
            idx = [i for i in range(len(L)) if g_of.get(i, 0) == gi]; mx = None
            for j in range(0, len(idx), 16):
                q = idx[j:j + 16]; y = op('Conv', [x, const(w[q]), const(bi[q])], kernel_shape=[1] * 3)
                if len(q) > 1: y = op('ReduceMax', [y], axes=[1], keepdims=1)
                mx = y if mx is None else op('Max', [mx, y])
            parts.append(mx)
        y = op('ArgMax', [op('Concat', parts, axis=1)], axis=1, keepdims=0)
        nodes.append(H.make_node('Cast', [y], ['labels'], to=T.UINT8)); info = H.make_tensor_value_info('labels', T.UINT8, [1, None, None, None])
    left = [k for k in W if k not in used and 'all_modules' not in k and not k.startswith('decoder.encoder') and 'seg_layers' not in k]
    assert not left, left[:5]
    g = H.make_graph(nodes, 'totalsegmentator_3mm', [H.make_tensor_value_info('image', T.FLOAT, [1, 1, None, None, None])], [info], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], ir_version=8); onnx.checker.check_model(m); onnx.save(m, out)
    p = plans['foreground_intensity_properties_per_channel']['0']
    print(out, round(sum(v.size for k, v in W.items() if k in used) / 1e6, 2), 'M tham số; patch', cfg['patch_size'], 'chuẩn hóa', [p[q] for q in ('percentile_00_5', 'percentile_99_5', 'mean', 'std')])

if __name__ == '__main__':
    f = [a for a in sys.argv[1:] if not a.startswith('--')]; main(f[0], f[1], '--full' in sys.argv, '--int8' in sys.argv)
