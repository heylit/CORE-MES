import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { R1 } from './satin-alma-siparis-degistir.veri.ts';

// 4217-2: sipariş grubu seçimi ve "Grupla" düğmesi yalnız satin-alma.yaz olana görünür. Siparişler sentetiktir (ORN-): açılış cevabına eklenir, yazma gitmez.
const klon = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const TEKLIF_B = '66a7778d-aa1f-45c6-8b81-cac226dbeaf1';

// R1 tek siparişli talep; üç sipariş: A1 ve A2 aynı tedarikçide, B1 başka tedarikçide.
function talep(sira: number, no: string, siparisId: number, teklifId?: string): Record<string, unknown> {
  const t = klon(R1);
  const karar = t['karar'] as { teklifId: string; siparisler: { no: string; id: number; grup: null; teklifId: string }[] };
  const sip = karar.siparisler[0]!;
  t['id'] = `00000000-0000-4000-8000-0000000042${String(sira).padStart(2, '0')}`;
  t['no'] = no;
  t['baslik'] = `ORN grup talebi ${String(sira)}`;
  sip.no = `SP-2026-90${String(sira)}`;
  sip.id = siparisId;
  sip.grup = null;
  if (teklifId !== undefined) { karar.teklifId = teklifId; sip.teklifId = teklifId; }
  return t;
}

const acilis = (talepler: Record<string, unknown>[]) => acilisCevabi.parse({
  kullanici: { id: 3, ad: 'Deneme Kullanıcı' }, talepler, tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

const SIPARISLER = [talep(1, 'ST-2026-961', 961), talep(2, 'ST-2026-962', 962), talep(3, 'ST-2026-963', 963, TEKLIF_B)];

async function ac(sayfa: Page, git: (yol: string) => Promise<void>): Promise<void> {
  await sayfa.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(SIPARISLER) }));
  await git('/satin-alma/siparisler');
}

test.describe('4217-2 Sipariş grubu: yetkiye bağlı gösterim', () => {
  test.describe('yazamayan hesap (yalnız okur)', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    test('liste gelir; seçim kutusu ve Grupla düğmesi görünmez', async ({ page, ac: git, ag }) => {
      await ac(page, git);
      // Önce veri geldi: sipariş satırları ekranda (yokluk testi boş ekranda da geçmesin).
      await expect(page.getByText('SP-2026-901').first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('SP-2026-903').first()).toBeVisible();
      await expect(page.getByRole('checkbox', { name: /^Seç: / })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Grupla/ })).toHaveCount(0);
      await expect(page.getByRole('toolbar', { name: 'Siparişler: toplu işlem' })).toHaveCount(0);
      expect(ag.yazmalar).toEqual([]);
    });
  });

  test.describe('yazabilen hesap (satın alma)', () => {
    test.use({ hesap: 'ornek.satinalma' });
    test('seçim kutuları görünür; iki sipariş seçilince ortak çubukta Grupla, başka tedarikçi seçilince neden bildirilir ve istek gitmez', async ({ page, ac: git, ag }) => {
      await ac(page, git);
      const kutu = (no: string) => page.getByRole('checkbox', { name: `Seç: ${no}` });
      await expect(kutu('SP-2026-901')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('checkbox', { name: /^Seç: SP-/ })).toHaveCount(3);
      await kutu('SP-2026-901').check();
      await kutu('SP-2026-902').check();
      const cubuk = page.getByRole('toolbar', { name: 'Siparişler: toplu işlem' });
      await expect(cubuk).toContainText('2 seçili');
      await expect(cubuk.getByRole('button', { name: 'Grupla' })).toBeEnabled();
      await kutu('SP-2026-903').check();
      await cubuk.getByRole('button', { name: 'Grupla' }).click();
      await expect(page.getByText('Siparişler aynı tedarikçinin olmalı.')).toBeVisible();
      expect(ag.yazmalar).toEqual([]);
    });
  });
});
