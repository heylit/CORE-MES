// Öğeyi yalnız dikeyde görünüme getirir: dikey kaydırma kaplarının scrollTop'u en yakın kenara göre değişir, scrollLeft'e dokunulmaz.
// scrollIntoView yatayı da kaydırır ve tahtanın süren düzgün yatay kaydırmasını (adım seçilince çubuğa kayma) keser (4246).
export function dikeyGorunumeGetir(el: HTMLElement): void {
  for (let kab = el.parentElement; kab !== null; kab = kab.parentElement) {
    if (kab.scrollHeight <= kab.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(kab).overflowY)) continue;
    const k = kab.getBoundingClientRect(), o = el.getBoundingClientRect();
    const ust = k.top + kab.clientTop, alt = ust + kab.clientHeight;
    let dy = 0;
    if (o.top < ust) dy = o.top - ust;
    else if (o.bottom > alt) dy = Math.min(o.bottom - alt, o.top - ust);
    if (Math.abs(dy) >= 1) kab.scrollTop += dy;
  }
}
