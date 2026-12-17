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

/** Onaylayanın talep onayı ekranının gövdesi: kalemler ve yanda onay kutusu (Onayla, Reddet; ret notu zorunlu). */
export function talepOnayiGovdesi(r: PurchaseRequest, benId: string | null | undefined, dortGoz = true): string {
  const hal = talepOnayiHali(r);
  const yetkili = talepiOnaylayabilir(r, benId, dortGoz);
  const kalemler = (r.items ?? []).map((it) => `<tr><td>${esc(it.name)}${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ''}</td><td class="r num">${it.qty === null || it.qty === undefined ? '–' : esc(String(it.qty))} ${esc(it.unit ?? '')}</td></tr>`).join('');
  const kutu = hal === 'reddedildi'
    ? '<p class="small muted">Reddedildi; talep sahibinde düzeltiliyor. Yeniden gönderilince burada yeniden bekler.</p>'
    : yetkili
      ? `<label class="f"><span>Not <small>— ret için zorunlu</small></span><input type="text" id="tap-note" placeholder="Örn. miktarı birimle yazın"></label>
    <div class="row sa-tap-dugmeler"><button class="btn good" data-act="talep-onayla">Onayla</button><button class="btn bad" data-act="talep-reddet">Reddet</button></div>`
      : '<p class="small muted">Talebi siz açtınız; onayı başka bir onaycı verir.</p>';
  return `<div class="sa-oy sa-talep-onayi"><div class="stack sa-oy-ana"><section class="panel"><div class="panel-h"><h2>Talep kalemleri</h2><span class="cnt">${(r.items ?? []).length}</span></div>
    <div class="tw"><table class="rt"><thead><tr><th>Kalem</th><th class="r">Miktar</th></tr></thead><tbody>${kalemler}</tbody></table></div>
    ${r.notes ? `<div class="panel-b small">${esc(r.notes)}</div>` : ''}</section></div>
    <aside class="sa-oy-yan"><section class="panel appr-act sa-oy-onay"><div class="panel-h"><h2>Talep onayı</h2><span class="spacer"></span>${hal === 'bekliyor' ? '<span class="flag warn">bekliyor</span>' : '<span class="flag bad">reddedildi</span>'}</div>
    <div class="panel-b stack"><p class="small muted">Onaylanınca talep satın almaya düşer ve teklif istenebilir. Reddedilirse not talep sahibine gider.</p>${gecmisHTML(r)}${kutu}</div></section></aside></div>`;
}
