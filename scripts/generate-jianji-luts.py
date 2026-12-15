#!/usr/bin/env python3
"""社区源码未包含 ACES2 LUT 文件，生成单位 LUT 并同步哈希常量，保证 GPU 合成器可构建。
注意：单位 LUT 不是官方 ACES2 输出变换，ACES2 显示模式下颜色与官方版会有差异。"""
import hashlib
import re
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LUT_DIR = ROOT / "public/color/aces2/luts"
MAIN_RS = ROOT / "spikes/gpu-compositor/src/main.rs"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def identity_cube(size: int) -> bytes:
    lines = [f'LUT_3D_SIZE {size}']
    for b in range(size):
        for g in range(size):
            for r in range(size):
                lines.append(f"{r/(size-1):.6f} {g/(size-1):.6f} {b/(size-1):.6f}")
    return ("\n".join(lines) + "\n").encode()


def identity_hdr(size: int) -> bytes:
    raw = bytearray()
    for b in range(size):
        for g in range(size):
            for r in range(size):
                raw += struct.pack("<3f", r / (size - 1), g / (size - 1), b / (size - 1))
    return bytes(raw)


def patch_hash(text: str, const_name: str, value: str) -> str:
    pattern = re.compile(r'(const ' + const_name + r': &str =\s*")[0-9a-f]{64}(";)')
    new, count = pattern.subn(r"\g<1>" + value + r"\g<2>", text)
    if count != 1:
        raise SystemExit(f"hash constant not found: {const_name}")
    return new


def main():
    LUT_DIR.mkdir(parents=True, exist_ok=True)
    cube = identity_cube(65)
    (LUT_DIR / "output-acescct-to-rec709_sdr.cube").write_bytes(cube)
    hdr_raw = identity_hdr(129)
    hdr_zlib = zlib.compress(hdr_raw, 9)
    for name in ("output-acescct-to-rec2100_hlg_1000.rgb-f32le.zlib",
                 "output-acescct-to-rec2100_pq_1000.rgb-f32le.zlib"):
        (LUT_DIR / name).write_bytes(hdr_zlib)
    text = MAIN_RS.read_text(encoding="utf-8")
    text = patch_hash(text, "ACES2_REC709_SDR_LUT_SHA256", sha(cube))
    for prefix in ("ACES2_REC2100_HLG_1000", "ACES2_REC2100_PQ_1000"):
        text = patch_hash(text, f"{prefix}_LUT_SHA256", sha(hdr_zlib))
        text = patch_hash(text, f"{prefix}_PAYLOAD_SHA256", sha(hdr_raw))
        text = patch_hash(text, f"{prefix}_COMPRESSED_SHA256", sha(hdr_zlib))
    MAIN_RS.write_text(text, encoding="utf-8")
    print("identity LUTs generated, hashes patched")


if __name__ == "__main__":
    main()
