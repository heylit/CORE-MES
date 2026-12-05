import { expect, tasmaOlc, test } from "./ortak.ts";

// Parça SOP'si (3957 1 b): geniş ekranda operasyon listesi ve seçili talimat yan yana; dar ekranda (768 altı) önce liste, operasyona
// dokununca yalnız talimat, "Operasyonlar" listeye döner. Cevap sahte veridir: örnek veride talimatlı rota yoktur; biçim sunucu
// testiyle (sunucu/moduller/proses/sop.test.ts) aynıdır.

const adim = (
  sira: number,
  baslik: string,
  kontrol: string,
  zorunlu: boolean,
) => ({
  sira,
  baslik,
  metin: "ORN açıklama",
  kontrol,
  zorunlu,
  medyaSayisi: 0,
});
const sablon = { id: 10, kod: "TS-ORN", ad: "CNC işleme: ilk parça" };
const CEVAP = {
  malzeme: { no: 1, kod: "ORN-PRC-1042", ad: "Deneme gövde flanşı" },
  rota: { revizyon: "B" },
  operasyonlar: [
    {
      opNo: 10,
      ad: "Torna ön işleme",
      fason: false,
      operasyonTipi: { id: 1, ad: "Torna (CNC)" },
      kaynak: "varsayilan",
      varsayilan: sablon,
      talimat: { surum: 2, koken: { sablon, surum: 3 } },
      taslak: null,
      adimlar: [
        adim(1, "Programı ve sıfır noktasını doğrula", "onay", true),
        adim(2, "İlk parçayı işle ve kritik ölçüyü ölç", "olcum", true),
      ],
    },
    {
      opNo: 20,
      ad: "Isıl işlem",
      fason: true,
      operasyonTipi: { id: 2, ad: "Fason işlem" },
      kaynak: "yok",
      varsayilan: null,
      talimat: null,
      taslak: null,
      adimlar: [],
    },
    {
      opNo: 30,
      ad: "Freze son işleme",
      fason: false,
      operasyonTipi: { id: 1, ad: "Torna (CNC)" },
      kaynak: "sablon",
      varsayilan: sablon,
      talimat: null,
      taslak: { surum: 1 },
      adimlar: [adim(1, "Programı ve sıfır noktasını doğrula", "onay", true)],
    },
  ],
};

test.describe("yönetici", () => {
  test.use({ hesap: "ornek.yonetici" });
  test("operasyon listesi ve talimat: genişte yan yana, darda biri; operasyon seçimi adrese yazılır; yatay taşma yok", async ({
    page,
    ag,
    ac,
  }, bilgi) => {
    await page.route("**/api/proses/sop?*", (r) => r.fulfill({ json: CEVAP }));
    await ac("/proses/sop?malzemeNo=1");
    const liste = page.getByRole("list", { name: "Operasyonlar" });
    await expect(liste.getByRole("button")).toHaveCount(3);
    await expect(page.getByText("Her operasyonun talimatı var")).toBeVisible();
    const dar = (page.viewportSize()?.width ?? 1280) < 768;
    const talimat = (op: number) =>
      page.getByRole("region", { name: `Op ${String(op)} talimatı` });
    if (dar) await expect(talimat(10)).toBeHidden();
    else await expect(talimat(10)).toBeVisible();

    await liste.getByRole("button", { name: /^30/ }).click();
    await expect(page).toHaveURL(/malzemeNo=1&op=30$/);
    await expect(talimat(30)).toBeVisible();
    await expect(talimat(30).getByText("Taslak v1")).toBeVisible();
    await expect(
      talimat(30).getByText(/emre varsayılan SOP'un adımları kopyalanır/),
    ).toBeVisible();
    if (dar) {
      await expect(liste).toBeHidden();
      await talimat(30).getByRole("button", { name: "Operasyonlar" }).click();
      await expect(liste).toBeVisible();
      await expect(page).toHaveURL(/malzemeNo=1$/);
    } else {
      await expect(liste).toBeVisible();
      await expect(
        talimat(30).getByRole("button", { name: "Operasyonlar" }),
      ).toBeHidden();
    }
    expect((await tasmaOlc(page)).belge, "yatay taşma").toBeLessThanOrEqual(0);
    await page.screenshot({
      path: bilgi.outputPath("proses-sop.png"),
      fullPage: true,
    });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, "SOP yalnız okur").toEqual([]);
  });
});

// 4209 A: talimat yazabilen SOP'ta yerinde yazar; sağ panel düzenleyiciye geçer, altında operasyonun şartnameleri okunur. Rota uçlarının
// cevabı sahte veridir (paylasilan/sozlesme/rota.ts biçimi); örnek veride talimatlı rota yoktur. Yayın, taslak ve sürüm kuralı
// rota uçlarınındır ve Reçete ve Rota'daki düzenleyiciyle aynıdır (sunucu testleri).
const TALIMAT = {
  surumler: [
    {
      surum: 2, metin: "", adimli: true, yazan: { id: 1, ad: "ORN Proses Müh." }, yazma: "2026-01-02T08:00:00Z", koken: null,
      adimlar: [
        { sira: 1, baslik: "Programı ve sıfır noktasını doğrula", metin: "Program adı iş emrindekiyle aynı olmalı.", asama: "uretim",
          kontrol: { tur: "onay" }, zorunlu: true, medya: [], hedefSureDk: null },
        { sira: 2, baslik: "İlk parçayı işle ve kritik ölçüyü ölç", metin: null, asama: "uretim",
          kontrol: { tur: "olcum", ad: "Çap", birim: "mm", alt: 7.99, ust: 8.01 }, zorunlu: true, medya: [], hedefSureDk: null },
      ],
    },
  ],
  taslak: null,
};
const URUN = {
  rotalar: [{ id: 4, standart: true }],
  revizyonlar: [{ id: 31, rotaId: 4, durum: "yururlukte" }],
};
const SARTNAMELER = {
  adimlar: [{
    opNo: 10,
    sartnameler: [{
      sira: 1, sartname: { id: 9, kod: "ORN-SRT-04", ad: "Delik toleransı" }, degerler: { derinlik: 12 }, eksikler: [], kapsamUyumsuz: false,
      yururlukte: { surumNo: 2, parametreler: [
        { anahtar: "cap", ad: "Çap", tur: "metin", birim: null, adimdaDegisir: false, varsayilan: "8 H7" },
        { anahtar: "derinlik", ad: "Derinlik", tur: "sayi", birim: "mm", adimdaDegisir: true, varsayilan: null },
      ] },
    }],
  }],
};

test.describe("talimat yazan", () => {
  test.use({ hesap: "ornek.yonetici" });
  test("SOP'ta yerinde talimat: düzenleyici ve şartnameler panelde; Vazgeç okumaya döner; yatay taşma yok", async ({
    page,
    ag,
    ac,
  }, bilgi) => {
    await page.route("**/api/proses/sop?*", (r) => r.fulfill({ json: CEVAP }));
    await page.route("**/api/rota/urunler/1/talimatlar/10", (r) => r.fulfill({ json: TALIMAT }));
    await page.route("**/api/rota/urunler/1", (r) => r.fulfill({ json: URUN }));
    await page.route("**/api/rota/revizyonlar/31/sartnameler", (r) => r.fulfill({ json: SARTNAMELER }));
    await ac("/proses/sop?malzemeNo=1&op=10");
    const talimat = page.getByRole("region", { name: "Op 10 talimatı" });
    await talimat.getByRole("button", { name: "Talimatı düzenle" }).click();
    await expect(talimat.getByRole("button", { name: "Sürüm 3'i yayınla" })).toBeVisible();
    await expect(page).toHaveURL(/\/proses\/sop\?malzemeNo=1&op=10$/);
    const sartname = talimat.getByRole("region", { name: "Şartnameler" });
    await expect(sartname.getByText("ORN-SRT-04 · Delik toleransı")).toBeVisible();
    await expect(sartname.getByText("Çap: 8 H7 · Derinlik: 12 mm")).toBeVisible();
    expect((await tasmaOlc(page)).belge, "yatay taşma").toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath("proses-sop-yerinde.png"), fullPage: true });
    await talimat.getByRole("button", { name: "Vazgeç" }).click();
    await expect(talimat.getByRole("button", { name: "Talimatı düzenle" })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, "Vazgeç yazmaz").toEqual([]);
  });
});

// proses.oku var, rota.talimat-yaz yok (ornek.kalite): SOP okunur, talimatı düzenleme düğmesi çıkmaz.
test.describe("talimat yazamayan", () => {
  test.use({ hesap: "ornek.kalite" });
  test('SOP görünür, "Talimatı düzenle" düğmesi yok', async ({
    page,
    ag,
    ac,
  }) => {
    await page.route("**/api/proses/sop?*", (r) => r.fulfill({ json: CEVAP }));
    await ac("/proses/sop?malzemeNo=1&op=10");
    const talimat = page.getByRole("region", { name: "Op 10 talimatı" });
    await expect(
      talimat.getByText("Programı ve sıfır noktasını doğrula"),
    ).toBeVisible();
    await expect(
      talimat.getByRole("button", { name: /Talimat(ı düzenle| yaz)/ }),
    ).toHaveCount(0);
    await expect(talimat.getByRole("link")).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
