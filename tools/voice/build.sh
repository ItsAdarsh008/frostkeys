#!/bin/sh
# voice.c -> voice.wasm, and voice.fma.wasm for engines with relaxed SIMD (fused multiply-add). Needs clang 16+ and wasm-ld
cd "$(dirname "$0")"
CC=${CC:-clang}
F="--target=wasm32 -O3 -msimd128 -mbulk-memory -mnontrapping-fptoint -Wall -Wextra -mllvm -enable-misched=false -mllvm -pre-RA-sched=source -fno-builtin -nostdlib -Wl,--no-entry,--strip-all,-z,stack-size=131072"
$CC $F voice.c -o voice.wasm && $CC $F -mrelaxed-simd voice.c -o voice.fma.wasm && ls -l voice*.wasm
