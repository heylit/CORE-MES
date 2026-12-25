import type { GorunumCihazi } from './cihazlar.ts';
import { adres } from './kapi.ts';

const kac = (s: string): string => s.replace(/[&<>"']/g, (k) => `&#${String(k.charCodeAt(0))};`);

const kutu = (c: GorunumCihazi, port: number): string => `<figure data-en="${String(c.en)}" data-boy="${String(c.boy)}">
<figcaption><b>${kac(c.ad)}</b> <small>${String(c.en)} x ${String(c.boy)}, ${kac(c.hesap)}</small>
<span><button type="button" data-is="cevir">Yan çevir</button><button type="button" data-is="yenile">Yenile</button></span></figcaption>
<iframe title="${kac(c.ad)}" allow="camera; microphone; fullscreen" width="${String(c.en)}" height="${String(c.boy)}" src="${adres(port)}${kac(c.yol)}"></iframe></figure>`;

// Tek dosyalık yerel sayfa: dış kaynak yok, betik yalnız çerçevenin boyunu çevirir ve yeniler.
export function gorunumSayfasi(cihazlar: readonly { cihaz: GorunumCihazi; port: number }[]): string {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Cihaz görünümü</title><style>
body{margin:24px;background:#dfe3e8;color:#1b2430;font:15px system-ui}
main{display:flex;gap:28px;align-items:flex-start}
figure{margin:0;flex:none}figcaption{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;margin:0 0 10px}
small{color:#4a5666}span{display:flex;gap:6px}
button{font:inherit;padding:6px 12px;border:1px solid #9aa6b5;border-radius:8px;background:#fff;cursor:pointer}
iframe{box-sizing:content-box;display:block;border:14px solid #111;border-radius:34px;background:#fff}
</style></head><body><p>Örnek veri. Burada yaptığınız kayıtlar deneme veritabanına yazılır.</p><main>
${cihazlar.map(({ cihaz, port }) => kutu(cihaz, port)).join('\n')}
</main><script>
document.querySelector('main').addEventListener('click', (o) => {
  const is = o.target.dataset.is; if (!is) return;
  const f = o.target.closest('figure'); const c = f.querySelector('iframe');
  if (is === 'yenile') { c.src = c.src; return; }
  const en = c.width; c.width = c.height; c.height = en;
});
</script></body></html>`;
}
