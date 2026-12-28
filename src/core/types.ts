/** Tọa độ mm trong hệ bệnh nhân DICOM LPS: x+ về bên trái, y+ ra sau, z+ lên đầu. */
export type Vec3 = [number, number, number];
export type Side = 'R' | 'L';

export interface StudyMeta {
  patientName: string; patientId: string; birthDate: string; sex: string;
  studyDate: string; seriesDescription: string; seriesUid: string;
  patientPosition: string; sliceThickness: number; kvp: string; kernel: string; contrast: string;
  synthetic?: boolean;
}

/** Khối CT đã chuẩn hóa: chỉ số tăng theo x+ (trái), y+ (sau), z+ (đầu). Giá trị HU. */
export interface Volume {
  data: Int16Array; dims: Vec3; spacing: Vec3; origin: Vec3; meta: StudyMeta; warnings: string[];
}
/** Hộp mm theo LPS. */
export interface Box { min: Vec3; max: Vec3 }

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
export const deg = (r: number) => (r * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;
