// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Sayfa stili o sayfadan çıkınca kalkmaz: iki modülün ya da modülle ortak bileşenin aynı adı kullanması, ekranları açılış sırasına göre bozar.
const KOK = join(process.cwd(), 'istemci', 'src');
type Dosya = readonly [yol: string, metin: string];

// Seçici listesini böler; :is(...) ve :not(...) içindeki virgül ayraç değildir.
function bol(secici: string): string[] {
  const l = [''];
  let derin = 0;
  for (const h of secici) {
    if (h === '(' || h === '[') derin += 1;
    if (h === ')' || h === ']') derin -= 1;
    if (h === ',' && derin === 0) l.push(''); else l[l.length - 1] += h;
  }
  return l.map((x) => x.trim());
}
// Tek başına biçimlenen sınıf: başka sınıfın içinde ya da yanında değil. Durum ekleri (:hover, [data-hal]) aynı sınıftır;
// :has(...) modülün kendi içeriğine bağlar, sayılmaz.
const TEK_SINIF = /^\.([A-Za-z][\w-]*)(?:\[[^\]]*\]|::?(?!has\()[a-z-]+(?:\([^)]*\))?)*$/;
function tekBasina(css: string): Set<string> {
  const y = new Set<string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)) {
    if (m[1]!.trim().startsWith('@')) continue;
    for (const s of bol(m[1]!)) { const k = TEK_SINIF.exec(s); if (k) y.add(k[1]!); }
  }
  return y;
}
const sahibi = (yol: string): string => (yol.startsWith('moduller/') ? yol.split('/')[1]! : 'ortak');
function cakisanlar(dosyalar: readonly Dosya[]): string[] {
  const yerler = new Map<string, Map<string, string>>();
  for (const [yol, metin] of dosyalar) for (const ad of tekBasina(metin)) yerler.set(ad, (yerler.get(ad) ?? new Map<string, string>()).set(sahibi(yol), yol));
  return [...yerler].filter(([, l]) => l.size > 1).map(([ad, l]) => `.${ad}: ${[...l.values()].sort().join(', ')}`).sort();
}

describe('sınıf adları (5461)', () => {
  it('bir sınıfı tek modül ya da tek ortak bileşen biçimler', () => {
    const dosyalar = globSync('**/*.css', { cwd: KOK }).map((d): Dosya => [d.replaceAll('\\', '/'), readFileSync(join(KOK, d), 'utf8')]);
    expect(dosyalar.length).toBeGreaterThan(50);
    expect(cakisanlar(dosyalar)).toEqual([]);
  });

  it('aynı ad iki modülde ya da modülle ortakta yakalanır; kendi kabı altındaki kural ve aynı modülün iki dosyası serbesttir', () => {
    const a = ['moduller/orna/a.css', '.tc-orn { color: red; } @media (min-width: 1px) { .tc-orn-ic[data-x]:hover, .b > .c { top: 0; } }'] as const;
    expect(cakisanlar([a, ['ortak/arayuz/o.css', '.tc-orn { top: 0; }']])).toEqual(['.tc-orn: moduller/orna/a.css, ortak/arayuz/o.css']);
    expect(cakisanlar([a, ['moduller/ornb/b.css', '.tc-orn-ic { top: 0; }']])).toEqual(['.tc-orn-ic: moduller/orna/a.css, moduller/ornb/b.css']);
    expect(cakisanlar([a, ['moduller/orna/c.css', '.tc-orn { top: 0; }']])).toEqual([]);
    expect(cakisanlar([a, ['moduller/ornb/b.css', '.tc-kok .tc-orn, .tc-orn:has(.tc-b), body:has(.x) :is(.y, .tc-orn) { top: 0; }']])).toEqual([]);
  });
});
