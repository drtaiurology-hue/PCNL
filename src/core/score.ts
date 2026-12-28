/**
 * Thang điểm S.T.O.N.E. nephrolithometry (Okhunov 2013). Ngưỡng từng mục đối chiếu theo Abdrabuh 2021 (PMC8052903).
 * Tổng 5–13 điểm, điểm càng cao thì khả năng sạch sỏi càng thấp.
 */
export type Obstruction = 'mild' | 'severe';
export type Calyces = '1-2' | '3' | 'staghorn';
export interface StoneScore { size: number; tract: number; obstruction: number; calyces: number; essence: number; total: number }
export function stoneScore(areaMm2: number, tractMm: number, obstruction: Obstruction, calyces: Calyces, hu: number): StoneScore {
  const s = {
    size: areaMm2 < 400 ? 1 : areaMm2 < 800 ? 2 : areaMm2 < 1600 ? 3 : 4, tract: tractMm <= 100 ? 1 : 2,
    obstruction: obstruction === 'mild' ? 1 : 2, calyces: { '1-2': 1, '3': 2, staghorn: 3 }[calyces], essence: hu <= 950 ? 1 : 2,
  };
  return { ...s, total: s.size + s.tract + s.obstruction + s.calyces + s.essence };
}
