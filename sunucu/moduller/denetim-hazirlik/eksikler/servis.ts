import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { EKSIK_DURUMLARI } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { EksiklerCevabi, EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { aletlerVeKayitlari } from '../../kalibrasyon/disari.ts';
import { aktarilmayanlar, belgeDenetimiKayitlari } from '../belge-denetimleri/servis.ts';
import { planEksikleri } from '../denetim-plani/servis.ts';
import { icDenetimOzetleri } from '../ic-denetimler/servis.ts';
import * as sorgular from '../sorgular.ts';
import { eksikKaynagi } from './kaynaklar.ts';
import {
  belgeDurumlari, defterKur, defterSatirlari, faaliyetSatirlari, gorulemeyenler, kalibrasyonSatirlari, kopyalanamayanSatirlari, okunamadiSatiri, tedarikciSatirlari, uygunsuzlukSatirlari,
} from './kurallar.ts';
import type { DenetimDefteri, KaynakAdi, TedarikciGirdisi } from './kurallar.ts';
import { planSatirlari } from './plan-kurallari.ts';

async function tedarikciler(db: Db): Promise<TedarikciGirdisi[]> {
  const firmalar = (await eksikKaynagi('firmalar')(db)).filter((f) => f.aktif && (f.tur === 'tedarikci' || f.tur === 'ikisi'));
  const durumlar = await eksikKaynagi('degerlendirmeler')(db, firmalar.map((f) => f.id));
  return firmalar.map((f) => {
    const d = durumlar.get(f.id);
    return { ad: f.ad, durum: d?.durum ?? null, kaynak: d?.kaynak ?? null, sonraki: d?.sonrakiDegerlendirme ?? null };
  });
}

// Ölçü aletleri bu modülün okuma işlemiyle açıktır (329 a); kalite kayıtlarının ayrıntısı kalite yetkisi ister, yetkisiz kişi yalnız sayıyı görür.
export async function eksikler(db: Db, kullanici: Kullanici, gunluk: Gunluk, bugun: string = tesisGunu(new Date())): Promise<EksiklerCevabi> {
  const islemVar = (islem: Kullanici['islemler'][number]): boolean => kullanici.islemler.includes(islem);
  const kaliteSayfasi = islemVar('sayfa.kalite-merkezi');
  const kalite = { ayrinti: islemVar('kalite-merkezi.oku'), sayfa: kaliteSayfasi };
  const satirlar: EksikSatiri[] = [];
  const kaynak = async (ad: KaynakAdi, oku: () => Promise<EksikSatiri[] | null>): Promise<void> => {
    const s = await sorgular.kaynakOku(db, oku);
    if (!s.tamam) gunluk.hata(`Denetim eksikleri: kaynak okunamadı (${ad})`, s.hata);
    satirlar.push(...((s.tamam ? s.deger : null) ?? [okunamadiSatiri(ad)]));
  };
  let defter: DenetimDefteri | null = null;
  await kaynak('kalibrasyon', async () => kalibrasyonSatirlari(await aletlerVeKayitlari(db, 1), bugun, islemVar('sayfa.kalibrasyon')));
  await kaynak('faaliyet', async () => faaliyetSatirlari(await eksikKaynagi('dofler')(db), (await eksikKaynagi('tarihsizler')(db)).dofler, bugun, kalite));
  await kaynak('uygunsuzluk', async () => uygunsuzlukSatirlari(await eksikKaynagi('ncrler')(db), (await eksikKaynagi('tarihsizler')(db)).ncrler, bugun, kalite));
  await kaynak('tedarikci', async () => tedarikciSatirlari(await tedarikciler(db), bugun, { ayrinti: islemVar('kalite-merkezi.tedarikci-gor'), sayfa: kaliteSayfasi }));
  await kaynak('defter', async () => {
    const eskiler = await aktarilmayanlar(db);
    defter = defterKur(eskiler ?? [], await belgeDenetimiKayitlari(db), await icDenetimOzetleri(db), bugun);
    return [...defterSatirlari(defter, bugun), ...planSatirlari(await planEksikleri(db, bugun), bugun), ...(eskiler === null ? [okunamadiSatiri('eski')] : kopyalanamayanSatirlari(eskiler))];
  });
  satirlar.push(...gorulemeyenler());
  const sira = (s: EksikSatiri): number => EKSIK_DURUMLARI.indexOf(s.durum);
  return { bugun, belgeler: belgeDurumlari(defter, bugun), satirlar: satirlar.sort((a, b) => sira(a) - sira(b)) };
}
