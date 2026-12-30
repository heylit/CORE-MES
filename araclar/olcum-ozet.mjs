import { readFileSync } from 'node:fs';
const m = new Map();
for (const l of readFileSync('olcum.txt', 'utf8').trim().split('\n')) { const [n, a, z] = l.split(' '); if (!m.has(n)) m.set(n, {}); m.get(n)[a] = Number(z); }
const cift = [['istendi', 'kurulacak'], ['kurulacak', 'kuruldu'], ['kuruldu', 'isci-hazir'], ['isci-hazir', 'modul-yuklendi'], ['modul-yuklendi', 'hesap-bitti'], ['hesap-bitti', 'cevap'], ['istendi', 'cevap']];
const satirlar = [...m.values()];
for (const [a, b] of cift) { const f = satirlar.filter((s) => s[a] && s[b]).map((s) => s[b] - s[a]).sort((x, y) => x - y); const q = (p) => (f[Math.min(f.length - 1, Math.floor(f.length * p))] ?? 0).toFixed(0); console.log(`OZET ${a}>${b} n=${f.length} orta=${q(0.5)} p90=${q(0.9)} encok=${q(1)}`); }
const t0 = Math.min(...satirlar.map((s) => s.istendi));
for (const s of satirlar.sort((x, y) => (y.cevap ?? 1e15) - y.istendi - (x.cevap ?? 1e15) + x.istendi).slice(0, 12)) console.log('YAVAS', ((s.istendi - t0) / 1000).toFixed(0) + '.sn', Object.entries(s).map(([k, v]) => `${k}=${(v - s.istendi).toFixed(0)}`).join(' '));
