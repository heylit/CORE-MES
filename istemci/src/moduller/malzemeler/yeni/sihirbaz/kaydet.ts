import { useState } from 'react';
import * as K from '../kurallar/index.ts';
import { kartIcerigiDegistiMi } from '../kart-icerigi.ts';
import { SAHIP_EKSIGI, sahibiEksikMi } from '../ortak/musteri-mali.tsx';
import * as S from '../sabitler/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { birimKilidiHatasi, kayitHatasi, useKartKaydet, useReceteRotaKopyasi, useRevizyonOlarakBagla } from '../veri.ts';
import type { SihirbazAdimi } from './AdimCubugu.tsx';
import type { Sihirbaz } from './baglam.ts';
import { ticariAdimiNo } from './bolum-degeri.ts';
import { ALT_BAG, altBag, kopyala, RECETE_KAYNAGI, receteKaynagi, type Taslak } from './durum.ts';

// Prototipteki yeni kimlik biçimi ('m' kart, 't' şablon): sunucu kendi kimliğini dönerse o geçerlidir.
export function yeniKimlik(on: string, ek = ''): string {
  return on + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + ek;
}

// Odak, adım çizildikten sonra verilir (prototipte setTimeout ile). Sayfa bu arada kapanmış olabilir (test ortamı da kapanınca
// belgeyi kaldırır): belge yoksa odak verilmez.
// icinde: kaydırılan bölümde odağın gideceği öğe.
export function odakla(id: string, kaydir = false, icinde?: string): void {
  window.setTimeout(() => {
    if (typeof document === 'undefined') return;
    const e = document.getElementById(id);
    if (!e) return;
    if (kaydir) e.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else e.focus();
    if (icinde) e.querySelector<HTMLElement>(icinde)?.focus({ preventScroll: true });
  }, 80);
}

const eksikAdlari = (l: readonly { ad: string }[]): string => l.map((x) => x.ad).join(', ');
// Ayarda zorunlu işaretlenen alan boşsa yeni kart ve taslak onaya gitmez, taslak kaydolur; aktif ve pasif kartın düzenlenmesi durmaz.
export const eksikleTaslakMi = (d: Taslak, kayitli: KartKaydi | null, b: K.KuralBaglami): boolean =>
  (kayitli === null || K.onayDurum(kayitli, b) === 'taslak') && K.onayEksikleri(d, b).length > 0;

export interface Kaydetme { calistir: () => Promise<void>; suruyor: boolean; ilerleme: string | null }

// Prototipte `saveItem` ve `saveVariants`. Denetim sırası ve iletiler prototipteki gibidir; son söz sunucunundur
// (kod, kategori, mükerrer gerekçesi ve sürüm uçta yeniden denetlenir).
// `rotayaDonulur`: kayıttan sonra Reçete ve Rota'ya dönülür (4352); kayıt bildirimini orası verir, iki bildirim üst üste çıkmaz.
export function useKaydet(s: Sihirbaz, adimlar: readonly SihirbazAdimi[], rotayaDonulur = false): Kaydetme {
  const kaydet = useKartKaydet();
  const kopyaIste = useReceteRotaKopyasi();
  const bagla = useRevizyonOlarakBagla();
  const [ilerleme, ilerlemeYaz] = useState<string | null>(null);
  const { taslak: D, b, kartlar, adimaGec, bildir, secimYaz, degistir, sonaKoy } = s;
  const son = adimlar.length - 1;
  const ticariAdimi = () => ticariAdimiNo(D, b, adimlar);
  const sahibiSor = (): boolean => {
    if (!sahibiEksikMi(D, kartlar)) return false;
    bildir(SAHIP_EKSIGI);
    adimaGec(ticariAdimi());
    odakla('tc-my-sahip', true, 'button');
    return true;
  };

  const gonder = async (kayit: KartKaydi) => {
    const c = await kaydet.mutateAsync({ kayit, ozet: K.kartOzeti(kayit, b) });
    return { id: c.id || String(kayit.id), kod: c.stok_kodu || kayit.com.kod };
  };
  // Kart kaydedildikten sonra gider: kopya isteği başarısızsa kart yine kayıtlıdır, kullanıcı Reçete ve Rota'da kopyalayabilir.
  const receteRotaIste = async (kimlik: string, kaynak: { no: number; ad: string }) => {
    try {
      const c = await kopyaIste.mutateAsync({ kimlik, kaynakUrunId: kaynak.no });
      degistir((d) => { delete d[RECETE_KAYNAGI]; });
      const gelmeyen = c.revizyon?.sartnameKopyasi?.gelmeyen.length ?? 0;
      bildir(c.durum === 'acildi'
        ? `${kaynak.ad} reçete ve rotası Reçete ve Rota'da taslak olarak açıldı.${gelmeyen > 0 ? ` ${String(gelmeyen)} şartname gelmedi; adları rotanın notunda.` : ''}`
        : `Kart onaylanınca ${kaynak.ad} reçete ve rotası Reçete ve Rota'da taslak olarak açılacak.`, gelmeyen > 0 ? 'uyari' : 'tamam');
    } catch (e) {
      bildir(`Kart kaydedildi; reçete ve rota kopyası istenemedi: ${kayitHatasi(e).ileti}`, 'hata');
    }
  };
  // 3438 a: yeni revizyon kartı kaydedilince ana kartın altına bağlanır. Bağ başarısızsa kart kayıtlıdır; ana kartın Alt kartlar bölümünden bağlanır.
  const revizyonBagla = async (kimlik: string, bag: { anaKimlik: string; anaKod: string }, etiket: string) => {
    try {
      await bagla.mutateAsync({ kimlik, anaKimlik: bag.anaKimlik, etiket });
      degistir((d) => { delete d[ALT_BAG]; });
      bildir(`Kart ${bag.anaKod} altına ${etiket} revizyonu olarak bağlandı; onaylanınca yürürlüğe alınabilir.`, 'tamam');
    } catch (e) {
      bildir(`Kart kaydedildi; revizyon bağı kurulamadı: ${kayitHatasi(e).ileti}`, 'hata');
    }
  };
  const hata = (e: unknown) => {
    const kullanim = birimKilidiHatasi(e);
    if (kullanim !== null) {
      const com = kartlar.find((x) => x.kimlik === D.id)?.kayit.com;
      secimYaz({ birimKilidi: { kod: com?.kod ?? '', eski: com?.birim ?? '', yeni: K.finalBirim(D, b), kullanim } });
      return;
    }
    const h = kayitHatasi(e);
    if (h.kod === 'kategori-yok') {
      const kat = D.g.kat;
      secimYaz({ katUyari: { mesaj: h.ileti, tur: D.tur, kat: typeof kat === 'string' ? kat : undefined } });
    }
    bildir(h.ileti, 'hata');
  };

  const tekKart = async () => {
    const n = K.isGen(D, b) ? son : 3;
    for (let i = 0; i < n; i += 1) {
      if (!K.stepOk(i, D, b)) {
        bildir(`Önce ${(adimlar[i]?.ad ?? '').toLocaleLowerCase('tr')} bölümünü tamamla.`);
        adimaGec(i);
        return;
      }
    }
    if (sahibiSor()) return;
    const onayEksigi = K.onayEksikleri(D, b);
    const kayitli = D.id ? kartlar.find((x) => x.kimlik === D.id)?.kayit ?? null : null;
    // Onaydaki kart ancak onaydan geri çekilerek taslak olur; eksikle kaydedilirse sunucu geri çevirir.
    if (onayEksigi[0] && kayitli && K.onayDurum(kayitli, b) === 'onayda') {
      bildir(`Kart onayda; kaydetmek için önce doldur: ${eksikAdlari(onayEksigi)}.`);
      adimaGec(onayEksigi[0].no);
      return;
    }
    const dupAyni = D.id ? [] : K.benzerKartlar(D, undefined, b).filter((r) => r.seviye === 'ayni');
    if (dupAyni.length && D._dupOk && !String(D._dupNeden ?? '').trim()) {
      bildir('Mükerrer kaydetmek için gerekçe yaz.');
      adimaGec(son);
      odakla('tc-my-mukerrer-neden');
      return;
    }
    const ilk = dupAyni[0];
    if (ilk && !D._dupOk) {
      bildir(`Aynı kart katalogda var: ${ilk.x.com.kod}. Farklı bir malzemeyse özetteki onay kutusunu işaretle.`);
      adimaGec(son);
      odakla('tc-my-mukerrer', true);
      return;
    }
    const kod = K.finalKod(D, b);
    if (kartlar.some((x) => x.kimlik !== D.id && x.kayit.com.kod === kod)) {
      bildir(`${kod} kodu katalogda zaten var${D._dupOk ? '; farklı malzeme olarak kaydetmek için ticari bilgilerde farklı bir kod yaz' : ''}. Kodu değiştir.`);
      adimaGec(ticariAdimi());
      odakla('tc-my-kod');
      return;
    }
    if (K.birimIstenir(D, b)) {
      bildir('Bu kartın birimi yok; stok birimini seçip kaydedin.');
      adimaGec(ticariAdimi());
      odakla('tc-my-stok-birimi');
      return;
    }

    if (altBag(D) && !String(D.g.rev ?? '').trim()) {
      bildir('Yeni revizyonun çizim revizyonunu (ör. R03) gir; kart bu etiketle ana kartın altına bağlanır.');
      return;
    }
    let item: Taslak = kopyala(D);
    const kaynak = receteKaynagi(D);
    const bag = altBag(D);
    delete item[RECETE_KAYNAGI];
    delete item[ALT_BAG];
    item.id = D.id ?? yeniKimlik('m');
    item.com.kod = kod;
    item.com.ad = K.finalAd(D, b);
    // Ekranda görünen birim karta yazılır; birimi boş eski kart da böylece birimini alır.
    item.com.birim = K.finalBirim(item, b);
    item.updatedAt = Date.now();
    delete item.vmode;
    delete item.vsel;
    const onceki = kayitli;
    item = K.kodlariSabitle(item, b);

    if (onceki && b.genel.onayAkisi && K.onayDurum(onceki, b) === 'aktif') {
      // Sunucunun yazdığı kısa kart (Logo'dan alınan, dolgu) düzenleme taslağında varsayılan alanlarla açılır; karşılaştırma aynı biçimdeki tabanladır.
      const f = K.diffItems(onceki, item, b);
      // Yalnız kartın standardı (2117-1 b) değiştiyse de talep gider; föy farkı onu göstermez, sunucu farkı gösterir.
      if (!f.length && !kartIcerigiDegistiMi(K.kodlariSabitle({ ...K.newDraft(b), ...kopyala(onceki) }, b), item) && !K.birimFarki(onceki, item, b) && !K.talepVar(onceki, b) && (onceki.standart ?? null) === (item.standart ?? null)) {
        bildir('Kartta değişiklik yok.');
        return;
      }
      const t = K.talepOlustur(onceki, item, b);
      try {
        const c = await gonder(t);
        const zaman = t.talep?.t ?? Date.now();
        degistir((d) => { d.talepGonderildi = zaman; });
        secimYaz({ sonKayit: c.id });
        bildir(`Değişiklik talebi gönderildi (${String(t.talep?.farklar.length ?? 0)} alan). ${c.kod} onaylanana kadar mevcut hâliyle kullanımda.`, 'tamam');
        if (kaynak) await receteRotaIste(c.id, kaynak);
      } catch (e) {
        hata(e);
      }
      return;
    }

    item = K.withRev(item, onceki, b);
    const taslakKalir = eksikleTaslakMi(D, onceki, b);
    item = taslakKalir ? { ...item, onay: onceki?.onay ? kopyala(onceki.onay) : { durum: 'taslak' } } : K.onayAta(item, onceki, b);
    if (item._dupOk && dupAyni.length) {
      item.mukerrerOnay = {
        by: b.kisi.id, byAd: b.kisi.ad, t: Date.now(), kartlar: dupAyni.map((r) => r.x.com.kod), neden: String(item._dupNeden ?? '').trim(),
      };
    }
    delete item._dupOk;
    delete item._dupNeden;
    if (!item.mukerrerOnay && onceki?.mukerrerOnay) item.mukerrerOnay = onceki.mukerrerOnay;
    try {
      const c = await gonder(item);
      degistir((d) => {
        d.id = c.id;
        d.com.kod = c.kod;
        d.rev = item.rev;
        d.onay = item.onay;
        delete d._dupOk;
      });
      // Taslak kalan kart rotaya ya da talebe bağlanmaz: eksik burada tamamlanınca dönülür.
      secimYaz({ sonKayit: c.id, sonKod: taslakKalir ? null : c.kod });
      if (D.fam && D.grade) sonaKoy(D.fam, K.clsKeyFor(D, b), D.grade);
      if (taslakKalir) bildir(`${c.kod} taslak olarak kaydedildi. ${b.genel.onayAkisi ? 'Onaya göndermek' : 'Aktifleştirmek'} için doldur: ${eksikAdlari(onayEksigi)}.`, 'uyari');
      else if (!rotayaDonulur) bildir(`${c.kod} kaydedildi${K.onayDurum(item, b) === 'onayda' ? '; onaya gönderildi' : ''}.`, 'tamam');
      if (kaynak) await receteRotaIste(c.id, kaynak);
      if (bag) await revizyonBagla(c.id, bag, String(item.g.rev ?? '').trim());
    } catch (e) {
      hata(e);
    }
  };

  const varyantlar = async () => {
    for (let i = 0; i < 2; i += 1) {
      if (!K.stepOk(i, D, b)) {
        bildir(`Önce ${(adimlar[i]?.ad ?? '').toLocaleLowerCase('tr')} bölümünü tamamla.`);
        adimaGec(i);
        return;
      }
    }
    if (sahibiSor()) return;
    const vs = K.variantList(D, b).filter((v) => !K.dimsErr(v, b)).slice(0, S.VMAX);
    if (!vs.length) {
      bildir('Kaydedilecek geçerli varyant yok.');
      adimaGec(2);
      return;
    }
    const varOlan = new Set(kartlar.map((x) => x.kayit.com.kod));
    let ok = 0;
    let skip = 0;
    let basarisiz: unknown = null;
    for (const [i, vd] of vs.entries()) {
      ilerlemeYaz(`${String(i + 1)} / ${String(vs.length)}`);
      const kod = K.variantKod(D, vd, [...varOlan], b);
      if (varOlan.has(kod) || K.benzerKartlar(vd, undefined, b).some((r) => r.seviye === 'ayni')) {
        skip += 1;
        continue;
      }
      let item: Taslak = kopyala(vd);
      delete item[RECETE_KAYNAGI];
      delete item[ALT_BAG];
      delete item.vmode;
      delete item.vsel;
      item.id = yeniKimlik('m', String(i));
      item.com.kod = kod;
      item.com.ad = K.variantAd(D, vd, b);
      item.com.birim = K.finalBirim(item, b);
      item.kodManual = true;
      item.adManual = true;
      item.updatedAt = Date.now();
      item = K.onayAta(K.withRev(K.kodlariSabitle(item, b), null, b), null, b);
      try {
        const c = await gonder(item);
        ok += 1;
        varOlan.add(c.kod);
      } catch (e) {
        basarisiz = e;
        break;
      }
    }
    secimYaz({ cokluKayit: { ok, skip } });
    if (basarisiz !== null) {
      const ileti = kayitHatasi(basarisiz).ileti;
      bildir(`${ileti} ${String(ok)} varyant kaydedilebildi.`, 'hata');
    } else {
      bildir(`${String(ok)} varyant kaydedildi${b.genel.onayAkisi && ok ? ' ve onaya gönderildi' : ''}${skip ? `, ${String(skip)} tanesi katalogda zaten olduğu için atlandı` : ''}.`, 'tamam');
    }
  };

  const calistir = async () => {
    if (kaydet.isPending) return;
    try {
      // Varyant modu yalnız yeni kartta: düzenlenen kart tek kart olarak kaydedilir.
      if (!D.id && K.variantList(D, b).length) await varyantlar();
      else await tekKart();
    } finally {
      ilerlemeYaz(null);
    }
  };

  return { calistir, suruyor: kaydet.isPending || kopyaIste.isPending || bagla.isPending || ilerleme !== null, ilerleme };
}
