import type { TalepOnayi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { PurchaseRequest } from './tipler.ts';
import { esc, fmtTs } from './util.ts';
import { kararVeren } from './onaylayan.ts';

// 4416 a: talebin kendi onayı (tek adım). Defterin son kaydı hâli söyler: gönder bekliyor, ret sahibinde; onay talebi taslağa geçirir.
export type TalepOnayiHali = 'bekliyor' | 'reddedildi' | null;

export function sonTalepOnayi(r: Pick<PurchaseRequest, 'talepOnaylari'>): TalepOnayi | null {
  return r.talepOnaylari?.at(-1) ?? null;
}

export function talepOnayiHali(r: Pick<PurchaseRequest, 'status' | 'talepOnaylari'>): TalepOnayiHali {
  if (r.status !== 'reqApproval') return null;
  return sonTalepOnayi(r)?.tur === 'ret' ? 'reddedildi' : 'bekliyor';
}

// 4577: dört göz açıkken açan kendi talebini onaylayamaz (sunucu talep edeni ve talep eden geçmişini de reddeder); düğme yalnız açana
// gizlenir. Kapalıyken açan da onaylar; onayı dört gözsüz yazılır.
export function talepiOnaylayabilir(r: Pick<PurchaseRequest, 'status' | 'talepOnaylari' | 'acanKisiId'>, benId: string | null | undefined, dortGoz = true): boolean {
  return talepOnayiHali(r) === 'bekliyor' && benId !== null && benId !== undefined && (!dortGoz || Number(benId) !== r.acanKisiId);
}

const TUR_ADI: Record<TalepOnayi['tur'], string> = { gonder: 'Onaya gönderildi', onay: 'Onaylandı', ret: 'Reddedildi' };

function gecmisHTML(r: PurchaseRequest): string {
  const kayitlar = r.talepOnaylari ?? [];
  if (!kayitlar.length) return '';
  return `<ul class="sa-oy-gecmis">${kayitlar.map((x) => `<li><span><b>${TUR_ADI[x.tur]}</b>, ${esc(kararVeren({ name: x.kisiAdi ?? '', vekaleten: x.vekaletenAdi }))}, ${fmtTs(Date.parse(x.zaman))}${x.dortGozsuz ? ' <span class="flag warn">dört gözsüz</span>' : ''}${x.notlar ? `: ${esc(x.notlar)}` : ''}</span></li>`).join('')}</ul>`;
}

/** Reddedilmiş talep onayının merkez gövdesi: kalemler, yanda bilgi ve geçmiş. 4665: bekleyen talep onayı talebin sayfasında verilir. */
export function talepOnayiGovdesi(r: PurchaseRequest): string {
  const kalemler = (r.items ?? []).map((it) => `<tr><td>${esc(it.name)}${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ''}</td><td class="r num">${it.qty === null || it.qty === undefined ? '–' : esc(String(it.qty))} ${esc(it.unit ?? '')}</td></tr>`).join('');
  return `<div class="sa-oy sa-talep-onayi"><div class="stack sa-oy-ana"><section class="panel"><div class="panel-h"><h2>Talep kalemleri</h2><span class="cnt">${(r.items ?? []).length}</span></div>
    <div class="tw"><table class="rt"><thead><tr><th>Kalem</th><th class="r">Miktar</th></tr></thead><tbody>${kalemler}</tbody></table></div>
    ${r.notes ? `<div class="panel-b small">${esc(r.notes)}</div>` : ''}</section></div>
    <aside class="sa-oy-yan"><section class="panel appr-act sa-oy-onay"><div class="panel-h"><h2>Talep onayı</h2><span class="spacer"></span><span class="flag bad">reddedildi</span></div>
    <div class="panel-b stack">${gecmisHTML(r)}<p class="small muted">Reddedildi; talep sahibinde düzeltiliyor. Yeniden gönderilince talebin sayfasında onay bekler.</p></div></section></aside></div>`;
}
