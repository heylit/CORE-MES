import type { Page } from '@playwright/test';

// Bir sayfanın yerleşim kusurları; boş liste kusursuzdur. Ana içerik kendi kaydırdığı için ölçü belge değil main'dir.
export function yerlesimKusurlari(sayfa: Page): Promise<string[]> {
  return sayfa.evaluate(async () => {
    const ana = document.querySelector<HTMLElement>('main.tc-kabuk-icerik');
    if (ana === null) return ['ana içerik yok'];
    const kusur: string[] = [];
    const ad = (e: Element): string => `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').split(' ')[0] ?? ''} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
    const yatay = ana.scrollWidth - ana.clientWidth;
    if (yatay > 0) kusur.push(`sayfa yana ${String(yatay)} px taşıyor`);
    const tasiyan = (e: Element, eksen: 'overflowX' | 'overflowY'): HTMLElement | null => {
      for (let u = e.parentElement; u !== null && u !== ana; u = u.parentElement) if (/auto|scroll/.test(getComputedStyle(u)[eksen])) return u;
      return null;
    };
    for (const e of ana.querySelectorAll<HTMLElement>('*')) {
      if (e.tagName === 'TEXTAREA' || e.scrollHeight <= e.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowY) || !e.checkVisibility()) continue;
      // Yalnız sayfa da kayıyorsa iki kaydırma iç içedir; sayfası sabit duran ekranın içi kayabilir.
      if (ana.scrollHeight > ana.clientHeight + 1) kusur.push(`ikinci dikey kaydırma: ${ad(e)}`);
    }
    // Kart düzenindeki tablonun başlığı yalnız ekran okuyucu içindir; kutusu bir pikseldir.
    const gizliKutuda = (d: Element): boolean => {
      for (let u = d.parentElement; u !== null && u !== ana; u = u.parentElement) if ((u.clientWidth <= 2 || u.clientHeight <= 2) && getComputedStyle(u).overflow !== 'visible') return true;
      return false;
    };
    const bak = (d: HTMLElement): string | null => {
      const k = d.getBoundingClientRect(), a = ana.getBoundingClientRect();
      if (k.width <= 2 || k.height <= 2) return null;
      if (tasiyan(d, 'overflowX') === null && (k.right > a.right + 1 || k.left < a.left - 1)) return `düğme ekrandan taşıyor: ${ad(d)}`;
      const [x, y] = [k.left + k.width / 2, k.top + k.height / 2];
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
      const ust = document.elementFromPoint(x, y);
      if (ust === null || d.contains(ust) || ust.contains(d) || (d.id !== '' && ust.closest(`label[for="${CSS.escape(d.id)}"]`) !== null)) return null;
      // Açık pencerenin perdesi arkasını bilerek örter.
      if (getComputedStyle(d).pointerEvents === 'none' || ust.closest('.tc-perde, [role="dialog"]') !== null) return null;
      return `düğme örtülü: ${ad(d)}, üstünde ${ad(ust)}`;
    };
    const olc = (d: HTMLElement): string | null => {
      d.scrollIntoView({ block: 'center', inline: 'center' });
      return bak(d);
    };
    // Kaydırılan düğme çizim beklenince yine kabının dışındaysa sayfa şeridi geri almıştır; bir kez olması olağandır, hep oluyorsa düğmeye ulaşılamaz.
    const geriKaydi = (d: HTMLElement): string | null => {
      const kap = tasiyan(d, 'overflowX')?.getBoundingClientRect(), k = d.getBoundingClientRect(), x = k.left + k.width / 2;
      return kap !== undefined && (x < kap.left || x > kap.right) ? `kaydırılan düğme geri kayıyor: ${ad(d)}` : null;
    };
    // Kaydırma olayı çizimle birlikte gelir. Makine yüklüyken çizim saniyelerce gecikir: o sürede şeridin oku eski yerde durur, kişi de eski
    // ekranı görür. Süre beklemek yetmez, iki çizim beklenir; çizim hiç gelmezse yine ölçülür.
    const cizim = (): Promise<void> => new Promise((tamam) => {
      setTimeout(tamam, 5_000);
      requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(tamam, 200); }); });
    });
    // Fabrika haritasının etiketleri kamerayla yer değiştirir, düğme sayılmaz.
    const ilkYer = ana.scrollTop;
    const supheli = [...ana.querySelectorAll<HTMLElement>('button:not(.tc-sahne-etiket), a[href], input, select')]
      .filter((d) => d.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && d.closest('[inert],[aria-hidden="true"]') === null && !gizliKutuda(d) && olc(d) !== null);
    // Kaydırınca kalkan ok ancak sonraki çizimde kalkar; sabit sütunun altında kalan düğme de sona kaydırınca çıkar. Şüpheli düğme her
    // konumda çizim beklendikten sonra, yeniden kaydırılmadan ölçülür; hiçbir konumda açılmıyorsa kusurdur.
    for (const d of supheli.slice(0, 40)) {
      let son: string | null = null, ortada: string | null = null;
      for (const yan of ['center', 'end', 'start'] as const) {
        for (let n = 0; n < 5; n += 1) {
          d.scrollIntoView({ block: 'center', inline: yan });
          await cizim();
          son = d.isConnected ? geriKaydi(d) ?? bak(d) : null;
          if (son === null) break;
        }
        if (son === null) break;
        ortada ??= son;
      }
      // Yazılan neden ortadaki ölçümdür: başa kaydırılan düğme hep sabit sütunun altına girer, asıl örteni gizler.
      if (son !== null) kusur.push(ortada ?? son);
    }
    ana.scrollTop = ilkYer;
    return kusur;
  });
}
