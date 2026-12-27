import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { okunus } from './okunus.ts';
import { sesAdi } from './ses-adi.ts';
import type { GosterimTanimi } from './tipler.ts';

// Gösterim cümlelerinin sesini üretir; bir cümle değişince elle koşulur. Eksik dosyayı ekler, cümlesi kalmayanı siler (--hepsi: baştan).
//   node istemci/src/ortak/gosterim/ses-uret.ts --python <python> --model <klasör> [--hepsi]
// Motor Antalia-2 Mini'dir (Apache-2.0): yapay erkek sesi, gerçek bir kişinin sesi değildir. Ayrı bir Python ortamına kurulur
// (pip install antalia-mini==1.0.1 torch numpy safetensors soundfile cmudict); depoya ve canlı pakete girmez. Model klasöründe
// huggingface.co/cloud0day3/antalia-mini sayfasının config.json, acoustic.fp16.safetensors ve vocoder.fp16.safetensors dosyaları durur.
// MP3'e ffmpeg çevirir.
const SESLER = fileURLToPath(new URL('./sesler/', import.meta.url));
const MODULLER = fileURLToPath(new URL('../../moduller/', import.meta.url));
// Tohum sabittir: aynı cümle her üretimde aynı okunur.
const MOTOR = `
import json, sys
from antalia_mini import Antalia
isler = json.load(sys.stdin)
Antalia(sys.argv[1], variant="fp16").say([i["okunus"] for i in isler], [i["dosya"] for i in isler], seed=7)
`;
// Atölyede tablet hoparlöründen duyulsun diye yükseltilir; tepeler sınırda tutulur.
const GURLUK = 'volume=5dB,alimiter=limit=0.89:level=false';

const { values: secim } = parseArgs({ options: { python: { type: 'string' }, model: { type: 'string' }, hepsi: { type: 'boolean', default: false } } });
if (secim.python === undefined || secim.model === undefined) throw new Error('--python ve --model gerekli (dosyanın başındaki açıklama)');

const cumleler = new Map<string, string>();
for (const dosya of globSync('*/izle.ts', { cwd: MODULLER }).sort()) {
  const { gosterimler } = await import(pathToFileURL(join(MODULLER, dosya)).href) as { gosterimler: readonly GosterimTanimi[] };
  for (const { metin } of gosterimler.flatMap((g) => g.bolumler.flatMap((b) => [...b.adimlar]))) cumleler.set(`${sesAdi(metin)}.mp3`, metin);
}

mkdirSync(SESLER, { recursive: true });
const olan = new Set(readdirSync(SESLER));
const artik = [...olan].filter((d) => !cumleler.has(d));
for (const d of artik) rmSync(join(SESLER, d));
const eksik = [...cumleler].filter(([d]) => secim.hepsi || !olan.has(d));
if (eksik.length > 0) {
  const gecici = mkdtempSync(join(tmpdir(), 'gosterim-sesi-'));
  try {
    const isler = eksik.map(([dosya, metin]) => ({ okunus: okunus(metin), dosya: join(gecici, `${dosya}.wav`) }));
    // -I: motor, çalışılan klasördeki dosyaları kendi paketi sanmaz.
    execFileSync(secim.python, ['-I', '-c', MOTOR, secim.model], { input: JSON.stringify(isler), stdio: ['pipe', 'inherit', 'inherit'] });
    for (const [dosya] of eksik) {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(gecici, `${dosya}.wav`), '-af', GURLUK, '-ac', '1', '-ar', '24000', '-b:a', '48k', '-map_metadata', '-1', '-write_xing', '0', join(SESLER, dosya)]);
    }
  } finally {
    rmSync(gecici, { recursive: true, force: true });
  }
}
console.log(`${String(cumleler.size)} cümle: ${String(eksik.length)} üretildi, ${String(artik.length)} silindi`);
