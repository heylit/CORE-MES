import type { ClipboardEvent, KeyboardEvent } from 'react';

const DURAK = 'input:not([type=radio], [type=checkbox], [type=hidden], :disabled, [readonly]), select:not(:disabled), textarea:not(:disabled, [readonly]), :is(button, input[type=checkbox])[data-durak=bos]:not(:disabled)';

const odakla = (alan: HTMLElement | undefined | null): boolean => {
  if (!alan) return false;
  alan.focus();
  if (alan instanceof HTMLInputElement && alan.type !== 'date') alan.select();
  return true;
};

/**
 * Formun tuşları. Enter yarım form kaydetmez, sıradaki alana geçer, Shift+Enter öncekine döner; son alandan sonra kaydetme düğmesine gelir. Ctrl+Enter her yerden kaydeder.
 * Çok satırlı kutuda Enter satır açar; `data-enter-ilerler` taşıyan yapıştırma kutusunda ilerletir, satırı Shift+Enter açar.
 * Boş duran zorunlu işaret takımının ilk kutusu `data-durak="bos"` taşır; Enter onu atlamaz.
 * `data-sutun` taşıyan kaptaki kutular bir sütundur: Enter ve ok tuşları sütunda gezer, sütunun sonunda Enter `data-sutun-sonrasi` kabına geçer.
 */
export function formTuslari(o: KeyboardEvent<HTMLFormElement>): void {
  const alan = o.target, form = o.currentTarget;
  // Formdan açılan pencerenin olayı React ağacından buraya kabarır; o pencerenin tuşları kendisinindir.
  if (!(alan instanceof HTMLElement) || !form.contains(alan) || o.nativeEvent.isComposing) return;
  if (o.key === 'Enter' && (o.ctrlKey || o.metaKey)) {
    o.preventDefault();
    const kaydet = form.querySelector<HTMLButtonElement>('button[type=submit]');
    // Basılı tutulan tuş yinelenir: ilk basışta çıkan uyarıyı kişi okumadan onaylardı.
    if (!o.repeat && !kaydet?.disabled) form.requestSubmit();
    return;
  }
  const ilerleyen = o.key === 'Enter' && ((alan instanceof HTMLTextAreaElement && alan.dataset.enterIlerler !== undefined && !o.shiftKey) || alan.dataset.durak === 'dolu');
  if (!(alan instanceof HTMLInputElement || alan instanceof HTMLSelectElement || ilerleyen)) return;
  // Kutunun kendisi ya da içinde durduğu tablo tuşu kullandıysa (aramada seçim, kalemden kaleme geçiş) form karışmaz; Shift+Enter hep geri götürür.
  if (o.defaultPrevented && !(o.key === 'Enter' && o.shiftKey)) return;
  // Tarih kutusunda ok tuşu günü değiştirir.
  const ok = (o.key === 'ArrowDown' || o.key === 'ArrowUp') && !(alan instanceof HTMLInputElement && alan.type === 'date');
  if (o.key !== 'Enter' && (!ok || o.shiftKey || o.altKey)) return;
  // Hangi tuşla birlikte basılırsa basılsın Enter tarayıcının kendi gönderimini başlatmaz.
  if (!ok) o.preventDefault();
  if (o.altKey) return;
  const geri = ok ? o.key === 'ArrowUp' : o.shiftKey, ad = alan.closest<HTMLElement>('[data-sutun]')?.dataset.sutun;
  const sutun = ad === undefined ? [] : [...form.querySelectorAll<HTMLElement>(`[data-sutun="${ad}"] input:not(:disabled, [readonly])`)], yer = sutun.indexOf(alan);
  const sutunda = yer >= 0 && odakla(sutun[yer + (geri ? -1 : 1)]);
  if (ok) { if (sutunda) o.preventDefault(); return; }
  if (sutunda || (yer >= 0 && !geri && odakla(form.querySelector<HTMLElement>(`[data-sutun-sonrasi] :is(${DURAK})`)))) return;
  // Durak olmayan kutudan (işaret, seçim düğmesi) da belge sırasındaki komşuya gidilir.
  const yon = geri ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const komsular = [...form.querySelectorAll<HTMLElement>(DURAK)].filter((x) => (alan.compareDocumentPosition(x) & yon) !== 0 && x.closest('details:not([open])') === null);
  if (!odakla(geri ? komsular.at(-1) : komsular[0]) && !geri) form.querySelector<HTMLElement>('button[type=submit]')?.focus();
}

/** Excel'den çok hücreli yapıştırma: tabloyu verir. Tek hücrede null döner, tarayıcı kutuya kendisi yapıştırır. */
export function tabloYapistir(o: ClipboardEvent): string[][] | null {
  const satirlar = o.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((x) => x.split('\t').map((y) => y.trim()));
  if (satirlar.length < 2 && (satirlar[0]?.length ?? 0) < 2) return null;
  o.preventDefault();
  return satirlar;
}
