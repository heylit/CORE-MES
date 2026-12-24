import type { Page } from '@playwright/test';
import { alan, kartGovdesi } from '../../senaryolar/uretim.ts';
import { bekleGorunsun, dugme, sayfaAc, tikla, yaz } from '../../tiklama/ekran.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';

// Malzeme listesi elli satırda sayfalanır: 60 kart ikinci sayfaya taşar.
const ADET = 60, SAYFA = 50, AYNI_ANDA = 6;
const TOPLAM = '60 kart aranır: toplam 60, iki sayfada 50 + 10, hiçbiri iki kez değil';
const SIRALA = 'Koda göre azalan sıralanır: ilk sayfa en büyük koddan başlar, ikinci sayfa kaldığı yerden sürer';
const SUZ = 'İkinci sayfadayken arama daraltılır: 10 kart, liste ilk sayfadan başlar';
const SON = 'Ekran hatası yok';

export const y13: TiklamaSenaryosu = {
  ad: 'Y13', baslik: 'İkinci sayfaya taşan listede sırala, süz, topla (4812)', tesis: 0,
  adimlar: [TOPLAM, SIRALA, SUZ, SON],
  async kos(s) {
    const { i, r } = s.k;
    const kok = r.kod('liste');
    const kodlar: string[] = [];
    let sayfa!: Page;
    const satirlar = (): Promise<string[]> => sayfa.locator('main.tc-kabuk-icerik table tbody tr').filter({ hasText: /MM-BNZ-/ })
      .evaluateAll((l) => l.map((t) => /MM-BNZ-\d+/.exec(t.textContent ?? '')?.[0] ?? ''));
    const ozet = async (): Promise<string> => (await bekleGorunsun('Sayfa özeti', sayfa.locator('.tc-sayfalama-ozet'))).innerText();
    const git = (ad: 'Sonraki sayfa' | 'İlk sayfa'): Promise<void> => tikla(ad, dugme(sayfa, ad));
    const ikiSayfa = async (): Promise<[string[], string[]]> => {
      await s.esit('İlk sayfa özeti', `${String(ADET)} kayıttan 1–${String(SAYFA)}`, ozet);
      const ilk = await satirlar();
      await git('Sonraki sayfa');
      await s.esit('İkinci sayfa özeti', `${String(ADET)} kayıttan ${String(SAYFA + 1)}–${String(ADET)}`, ozet);
      return [ilk, await satirlar()];
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      // Kartın adı sırasını taşır: ilk on kartın adında ON geçer.
      const sira = Array.from({ length: ADET }, (_, n) => n);
      await Promise.all(Array.from({ length: AYNI_ANDA }, async () => {
        for (let n = sira.shift(); n !== undefined; n = sira.shift()) {
          const kimlik = `${kok}-${String(n)}`.toLowerCase();
          const c = await i.yaz('ornek.planlama', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, kartGovdesi('mamul', kimlik, 'MM-BNZ-00001', `${kok}${n < 10 ? 'ON' : 'KALAN'}`, 'taslak', null));
          kodlar.push(String(alan(c, 'stok_kodu')));
        }
      }));
      kodlar.sort();
      sayfa = (await s.cihaz('ornek.planlama')).sayfa;
      await sayfaAc(sayfa, '/malzemeler');
    });
    await s.adim(TOPLAM, async () => {
      await yaz('Katalogda ara', sayfa.getByLabel('Katalogda ara'), kok);
      const [ilk, ikinci] = await ikiSayfa();
      await s.esit('Satır sayısı', [SAYFA, ADET - SAYFA], () => Promise.resolve([ilk.length, ikinci.length]), 0);
      await s.esit('İki sayfadaki kartlar', kodlar, () => Promise.resolve([...ilk, ...ikinci].sort()), 0);
    });
    await s.adim(SIRALA, async () => {
      await git('İlk sayfa');
      const baslik = sayfa.getByRole('columnheader', { name: /^Malzeme kodu/ });
      for (let n = 0; n < 3 && await baslik.getAttribute('aria-sort') !== 'descending'; n += 1) await tikla('Malzeme kodu', baslik.getByRole('button', { name: /^Malzeme kodu/ }));
      const [ilk, ikinci] = await ikiSayfa();
      await s.esit('Azalan sıra, iki sayfa art arda', [...kodlar].reverse(), () => Promise.resolve([...ilk, ...ikinci]), 0);
    });
    await s.adim(SUZ, async () => {
      await yaz('Katalogda ara', sayfa.getByLabel('Katalogda ara'), `${kok}ON`);
      await s.esit('Daralan listenin satırları', 10, async () => (await satirlar()).length);
      await s.esit('Daralan listenin özeti', '10 kayıttan 1–10', ozet);
    });
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
};
