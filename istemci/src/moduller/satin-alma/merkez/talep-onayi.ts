import type { TalepOnayi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { PurchaseRequest } from './tipler.ts';
import { esc, fmtTs } from './util.ts';
import { kararVeren } from './onaylayan.ts';

// 4416 a: talebin kendi onayı. Defterin son kaydı hâli söyler: gönder bekliyor (1. onay verildiyse de gönder satırıdır), ret sahibinde; onay talebi taslağa geçirir.
export type TalepOnayiHali = 'bekliyor' | 'reddedildi' | null;

// 5124: içerik kaydı ('duzenleme') karar değildir; hâl ondan önceki kayıttan okunur (sunucudaki sonOnayKaydi ile aynı).
export function sonTalepOnayi(r: Pick<PurchaseRequest, 'talepOnaylari'>): TalepOnayi | null {
  return r.talepOnaylari?.findLast((x) => x.onayKaldirma !== 'duzenleme') ?? null;
}

/** Talep 1. onayı (planlama) bekliyor; 2. onaycının sırası gelmedi. */
export const planlamaBekliyorMu = (r: Pick<PurchaseRequest, 'status' | 'talepOnaylari'>): boolean =>
  r.status === 'reqApproval' && sonTalepOnayi(r)?.asama === 'planlama_bekliyor';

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
// 5124: onayın kaldırılması ve onaysız düzenleme deftere ret satırı olarak girer; ret diye okunmaz.
const KALDIRMA_ADI: Record<NonNullable<TalepOnayi['onayKaldirma']>, string> = { kaldirma: 'Onayı kaldırıldı', duzenleme: 'Düzenlendi' };
const kayitAdi = (x: TalepOnayi): string => (x.onayKaldirma ? KALDIRMA_ADI[x.onayKaldirma]
  : x.asama !== 'planlama' ? TUR_ADI[x.tur] : x.tur === 'ret' ? '1. onayda reddedildi' : '1. onay verildi');

function gecmisHTML(r: PurchaseRequest): string {
  const kayitlar = r.talepOnaylari ?? [];
  if (!kayitlar.length) return '';
  return `<ul class="sa-oy-gecmis">${kayitlar.map((x) => `<li><span><b>${kayitAdi(x)}</b>, ${esc(kararVeren({ name: x.kisiAdi ?? '', vekaleten: x.vekaletenAdi }))}, ${fmtTs(Date.parse(x.zaman))}${x.dortGozsuz ? ' <span class="flag warn">dört gözsüz</span>' : ''}${x.notlar ? `: ${esc(x.notlar)}` : ''}</span></li>`).join('')}</ul>`;
}

/** Talebin onayı kaldırıldı ve henüz yeniden gönderilmedi (son gönderimden sonra kaldırma satırı var). */
export function onayiKalkti(r: Pick<PurchaseRequest, 'status' | 'talepOnaylari'>): boolean {
  const l = r.talepOnaylari ?? [];
  return r.status === 'reqApproval' && l.slice(l.findLastIndex((x) => x.tur === 'gonder') + 1).some((x) => x.onayKaldirma === 'kaldirma');
}

/** Reddedilmiş talep onayının merkez gövdesi: kalemler, yanda bilgi ve geçmiş. 4665: bekleyen talep onayı talebin sayfasında verilir. */
export function talepOnayiGovdesi(r: PurchaseRequest): string {
  const kalkti = onayiKalkti(r);
  const kalemler = (r.items ?? []).map((it) => `<tr><td>${esc(it.name)}${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ''}</td><td class="r num">${it.qty === null || it.qty === undefined ? '–' : esc(String(it.qty))} ${esc(it.unit ?? '')}</td></tr>`).join('');
  return `<div class="sa-oy sa-talep-onayi"><div class="stack sa-oy-ana"><section class="panel"><div class="panel-h"><h2>Talep kalemleri</h2><span class="cnt">${(r.items ?? []).length}</span></div>
    <div class="tw"><table class="rt"><thead><tr><th>Kalem</th><th class="r">Miktar</th></tr></thead><tbody>${kalemler}</tbody></table></div>
    ${r.notes ? `<div class="panel-b small">${esc(r.notes)}</div>` : ''}</section></div>
    <aside class="sa-oy-yan"><section class="panel appr-act sa-oy-onay"><div class="panel-h"><h2>Talep onayı</h2><span class="spacer"></span><span class="flag ${kalkti ? 'warn">onayı kaldırıldı' : 'bad">reddedildi'}</span></div>
    <div class="panel-b stack">${gecmisHTML(r)}<p class="small muted">${kalkti ? 'Onayı kaldırıldı; talep düzenleniyor.' : 'Reddedildi; talep sahibinde düzeltiliyor.'} Yeniden gönderilince talebin sayfasında onay bekler.</p></div></section></aside></div>`;
}
