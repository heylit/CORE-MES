import type { Page } from '@playwright/test';

// Ekranın telefonda kullanılıp kullanılamadığının ölçüsü; tarayıcının içinde, görünen kutulardan alınır. Karar kurallar.ts'tedir.
export interface Olcum {
  // Sayfanın, ana içeriğin ya da açık pencerenin yana taşması. Kendi kabında yana kayan tablo sayılmaz.
  tasma: number;
  // Aynı katmanda üst üste binen iki düğme: "ad x ad".
  ustUste: string[];
  // Kabının dibine oturmadan içeriğin üstünde asılı duran sabit düğme ve altında kalan alan: "düğme > alan". Widget şeridi bilerek
  // yüzer; onda yalnız kaydırınca da altından çıkmayan alan yazılır.
  asili: string[];
  // Açılışta widget şeridinin altında olup kaydırınca çıkan öğe sayısı.
  seritAltinda: number;
  // Dokunma hedefi 40 pikselden dar ya da alçak olan, görünen öğe sayısı.
  kucuk: number;
}

export function olc(sayfa: Page): Promise<Olcum> {
  return sayfa.evaluate(async () => {
    const EN_AZ = 40;
    const SECICI = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], summary';
    const kutu = (e: Element): DOMRect => e.getBoundingClientRect();
    const gorunur = (e: Element): boolean => {
      const s = getComputedStyle(e);
      const r = kutu(e);
      return e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && Number(s.opacity) > 0.05 && s.clipPath === 'none' && r.width > 2 && r.height > 2 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
    };
    // Ad tabanın anahtarıdır: tarih, sayı ya da kayıt adı taşıyan düğme her gün başka ad alır, o yüzden sınıfıyla anılır.
    const ad = (e: Element): string => {
      const m = (e.getAttribute('aria-label') ?? ((e as HTMLElement).innerText || (e.getAttribute('title') ?? ''))).replace(/\s+/g, ' ').trim();
      return m !== '' && m.length <= 30 && !/\d/.test(m) ? m : `${e.tagName.toLowerCase()}.${e.classList[0] ?? e.parentElement?.classList[0] ?? ''}`;
    };
    const kesisim = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
    // Açık pencere varken arkası kullanılmaz; ölçü en üstteki pencerenindir.
    const pencereler = [...document.querySelectorAll('[role=dialog]')].filter(gorunur);
    const kok: Element = pencereler.at(-1) ?? document.body;
    // Birkaç saniye durup giden ileti kalıcı düzen değildir; iletinin düğmesi ölçülmez.
    const GECICI = '[role=status], [role=alert], [aria-live]';
    const ogeler = [...kok.querySelectorAll(SECICI)].filter((e) => gorunur(e) && e.closest(GECICI) === null);
    const sabitKap = (e: Element): Element | null => {
      for (let k: Element | null = e; k !== null && k !== kok; k = k.parentElement) if (getComputedStyle(k).position === 'fixed') return k;
      return null;
    };
    const vurulan = (e: Element): boolean => {
      const r = kutu(e);
      const o = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      return o !== null && (e.contains(o) || o.contains(e) || (e.closest('label')?.contains(o) ?? false));
    };

    // Telefon benzetiminde innerWidth taşan içerikle birlikte büyür; ekranın eni clientWidth'tir.
    const tasan = (e: Element | null): number => (e === null ? 0 : e.scrollWidth - e.clientWidth);
    const pencereKaplari = kok === document.body ? [] : [kok, ...kok.querySelectorAll('.tc-pencere-govde')];
    const tasma = Math.max(0, ...[document.documentElement, document.querySelector('main.tc-kabuk-icerik'), ...pencereKaplari].map(tasan));

    // Kabın içinde kayıp görünmeyen parça çakışma sayılmaz: ikisi de aynı kayan kapta ve kabın görünen alanında olmalıdır.
    const kayan = (e: Element): Element => {
      for (let k = e.parentElement; k !== null; k = k.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(k).overflow)) return k;
      return document.body;
    };
    // Yapışık sütun ya da başlık, kap kaydırılınca altındakini açar; kayacak yeri olmayan kapta çakışma kalıcıdır.
    const yapisik = (e: Element): Element | null => {
      const kap = kayan(e);
      if (kap.scrollWidth <= kap.clientWidth && kap.scrollHeight <= kap.clientHeight) return null;
      for (let k: Element | null = e; k !== null && k !== kap; k = k.parentElement) if (getComputedStyle(k).position === 'sticky') return k;
      return null;
    };
    const dugmeler = ogeler.filter((e) => !e.matches('input, select, textarea') && sabitKap(e) === null);
    const ustUste: string[] = [];
    dugmeler.forEach((a, n) => {
      for (const b of dugmeler.slice(n + 1)) {
        if (a.contains(b) || b.contains(a) || kayan(a) !== kayan(b) || yapisik(a) !== yapisik(b)) continue;
        const kap = kutu(kayan(a));
        if (kesisim(kutu(a), kutu(b)) && kesisim(kutu(a), kap) && kesisim(kutu(b), kap)) ustUste.push(`${ad(a)} x ${ad(b)}`);
      }
    });

    // Şerit yerini kaydırmadan 250 ms sonra yeniden bulur; ondan önce bakılırsa eski yer ölçülür.
    const dinsin = () => new Promise((c) => { setTimeout(c, 400); });
    // Öğe, kendi tablosu dahil bütün kayan kaplarıyla ortaya getirilir. Sona yakın öğe ortaya gelemez: sayfa sonunda şeride yer
    // bırakılmamışsa altında kalır. Ölçüm sayfayı bulduğu yerde bırakır.
    const kaydirincaDaOrtulu = async (e: Element, serit: Element): Promise<boolean> => {
      const kaplar: [Element, number, number][] = [];
      for (let k = e.parentElement; k !== null; k = k.parentElement) kaplar.push([k, k.scrollLeft, k.scrollTop]);
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
      // scrollIntoView taşanı gizleyen kabı da kaydırır; kişi onu kaydıramaz, eski yerine alınır. Gövdenin gizlemesi sayfanındır.
      const gizler = (k: Element, yon: 'overflowX' | 'overflowY'): boolean =>
        (k === document.scrollingElement ? [k, document.body] : [k]).some((x) => getComputedStyle(x)[yon] === 'hidden');
      for (const [k, x, y] of kaplar) k.scrollTo({ left: gizler(k, 'overflowX') ? x : k.scrollLeft, top: gizler(k, 'overflowY') ? y : k.scrollTop, behavior: 'instant' });
      await dinsin();
      const ortulu = !e.isConnected || kesisim(kutu(e), kutu(serit));
      for (const [k, x, y] of kaplar) k.scrollTo({ left: x, top: y, behavior: 'instant' });
      await dinsin();
      return ortulu;
    };
    const asili: string[] = [];
    const bakilanSerit = new Set<Element>();
    let seritAltinda = 0;
    const dip = kok === document.body ? kutu(document.querySelector('.tc-kabuk-alt') ?? document.body) : null;
    for (const d of ogeler.filter((e) => e.matches('button, .tc-dugme'))) {
      const kap = sabitKap(d);
      if (kap === null) continue;
      const alt = dip !== null && dip.height > 0 && dip.top > innerHeight / 2 ? dip.top : Math.min(innerHeight, kutu(kok).bottom);
      if (alt - kutu(kap).bottom <= 4 || kutu(kap).height > innerHeight / 2) continue;
      const altinda = ogeler.filter((e) => !kap.contains(e) && sabitKap(e) !== kap && kesisim(kutu(e), kutu(kap)));
      if (kap.matches('.tc-wg-serit')) {
        // Şeridin düğmeleri birlikte durur: altındaki bir kez aranır.
        if (!bakilanSerit.has(kap)) {
          bakilanSerit.add(kap);
          for (const e of altinda) {
            if (await kaydirincaDaOrtulu(e, kap)) asili.push(`Widget şeridi > ${ad(e)}`);
            else seritAltinda += 1;
          }
        }
        continue;
      }
      const alan = altinda[0];
      if (alan !== undefined) asili.push(`${ad(d)} > ${ad(alan)}`);
    }

    const kucuk = ogeler.filter((e) => {
      const hedef = e.matches('input[type=checkbox], input[type=radio]') ? e.closest('label') ?? e : e;
      const r = kutu(hedef);
      return Math.min(r.width, r.height) < EN_AZ && vurulan(e);
    }).length;
    return { tasma, ustUste: [...new Set(ustUste)], asili: [...new Set(asili)], seritAltinda, kucuk };
  });
}

// Öğenin tamamı görünen alanda ve üstü örtülmemiş mi: operatör sayacı ve ana düğmeyi kaydırmadan görmelidir.
export async function gorunenAlandaMi(sayfa: Page, secici: string): Promise<boolean> {
  return sayfa.locator(secici).filter({ visible: true }).evaluateAll((l) => l.some((e) => {
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return false;
    const o = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return o !== null && (e.contains(o) || o.contains(e));
  }));
}

// Sayfa gerçekten açıldı mı: yetki, adres ya da veri hatasında ölçülen şey sayfa değil hata kutusudur ve temiz görünür.
export async function acilmamaNedeni(sayfa: Page): Promise<string | null> {
  return sayfa.evaluate(() => {
    const ana = document.querySelector('main.tc-kabuk-icerik');
    if (ana === null) return 'ana içerik çizilmedi';
    const baslik = [...ana.querySelectorAll('h1, h2, h3')].map((h) => (h as HTMLElement).innerText.trim()).find((m) => m === 'Yetkiniz yok' || m === 'Sayfa bulunamadı');
    if (baslik !== undefined) return baslik;
    const hata = ana.querySelector('.tc-durum-hata');
    if (hata !== null) return `hata kutusu: ${(hata as HTMLElement).innerText.trim().slice(0, 80)}`;
    return (ana as HTMLElement).innerText.trim() === '' && ana.querySelector('iframe') === null ? 'ana içerik boş' : null;
  });
}
