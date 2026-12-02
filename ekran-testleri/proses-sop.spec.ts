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

// proses.oku var, rota.talimat-yaz yok (ornek.kalite): SOP okunur, talimata yazma bağlantısı çıkmaz.
test.describe("talimat yazamayan", () => {
  test.use({ hesap: "ornek.kalite" });
  test('SOP görünür, "Talimatı düzenle" bağlantısı yok', async ({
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
      talimat.getByRole("link", { name: /Talimat(ı düzenle| yaz)/ }),
    ).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
