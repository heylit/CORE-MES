import type { ClipboardEvent, KeyboardEvent } from 'react';

const DURAK = 'input:not([type=radio], [type=checkbox], [type=hidden], :disabled, [readonly]), select:not(:disabled), textarea:not(:disabled, [readonly])';

const odakla = (alan: HTMLElement | undefined | null): boolean => {
  if (!alan) return false;
  alan.focus();
  if (alan instanceof HTMLInputElement && alan.type !== 'date') alan.select();
  return true;
};

/**
 * Formun tuşları. Enter yarım form kaydetmez, sıradaki alana geçer; son alandan sonra kaydetme düğmesine gelir. Ctrl+Enter her yerden kaydeder.
 * `data-sutun` taşıyan kaptaki kutular bir sütundur: Enter ve ok tuşları sütunda gezer, sütunun sonunda Enter `data-sutun-sonrasi` kabına geçer.
 */
export function formTuslari(o: KeyboardEvent<HTMLFormElement>): void {
  const alan = o.target, form = o.currentTarget;
  // Formdan açılan pencerenin olayı React ağacından buraya kabarır; o pencerenin tuşları kendisinindir.
  if (!(alan instanceof HTMLElement) || !form.contains(alan) || o.nativeEvent.isComposing) return;
  if (o.key === 'Enter' && (o.ctrlKey || o.metaKey)) {
    o.preventDefault();
    const kaydet = form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (!kaydet?.disabled) form.requestSubmit();
    return;
  }
  if (!(alan instanceof HTMLInputElement) || o.shiftKey || o.altKey) return;
  const ad = alan.closest<HTMLElement>('[data-sutun]')?.dataset.sutun;
  const sutun = ad === undefined ? [] : [...form.querySelectorAll<HTMLInputElement>(`[data-sutun="${ad}"] input:not(:disabled, [readonly])`)];
  const yer = sutun.indexOf(alan);
  if (yer >= 0 && (o.key === 'ArrowDown' || o.key === 'ArrowUp')) {
    if (odakla(sutun[yer + (o.key === 'ArrowDown' ? 1 : -1)])) o.preventDefault();
    return;
  }
  if (o.key !== 'Enter') return;
  o.preventDefault();
  if (yer >= 0 && odakla(sutun[yer + 1])) return;
  if (yer >= 0 && odakla(form.querySelector<HTMLElement>(`[data-sutun-sonrasi] :is(${DURAK})`))) return;
  const duraklar = [...form.querySelectorAll<HTMLElement>(`${DURAK}, input[type=checkbox]`)].filter((x) => x.closest('details:not([open])') === null);
  const sonraki = duraklar.slice(duraklar.indexOf(alan) + 1).find((x) => x.matches(DURAK));
  if (!odakla(sonraki)) form.querySelector<HTMLElement>('button[type=submit]')?.focus();
}

/** Excel'den çok hücreli yapıştırma: tabloyu verir. Tek hücrede null döner, tarayıcı kutuya kendisi yapıştırır. */
export function tabloYapistir(o: ClipboardEvent): string[][] | null {
  const satirlar = o.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((x) => x.split('\t').map((y) => y.trim()));
  if (satirlar.length < 2 && (satirlar[0]?.length ?? 0) < 2) return null;
  o.preventDefault();
  return satirlar;
}
