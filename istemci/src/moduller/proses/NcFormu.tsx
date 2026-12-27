import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  NcDurumu, NcKontrolu, NcProgramEkleGovdesi, NcProgramKaydetGovdesi, NcProgramYazmaCevabi, ProsesNcProgrami, ProsesRevizyonu,
} from '#paylasilan/sozlesme/proses.ts';
import {
  CokSatir, Dugme, FormPenceresi, Girdi, MakineSecici, MalzemeSecici, Secim, useBildirim, type SeciliKayit,
} from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { NC_DURUM, NC_KONTROL, TUM_REVIZYONLAR } from './nc.ts';

interface TakimSatiri { tNo: string; kart: SeciliKayit | null; tutucu: string; cikintiMm: string; islem: string }
interface AparatSatiri { kart: SeciliKayit | null; aciklama: string }

interface Degerler {
  programKimligi: string;
  parca: SeciliKayit | null;
  revizyonKodu: string;
  ad: string;
  kontrol: string;
  makine: SeciliKayit | null;
  camYazilimi: string;
  camDosyasi: string;
  sifirNoktasi: string;
  cevrimSuresiDk: string;
  durum: NcDurumu;
  aciklama: string;
  takimlar: TakimSatiri[];
  aparatlar: AparatSatiri[];
}

const metin = (x: string | null): string => x ?? '';
const ondalik = (x: string | null): string => (x === null ? '' : String(Number(x)).replace('.', ','));
const kartSecimi = (k: { id: number; kod: string; ad: string | null }): SeciliKayit => ({ id: k.id, kod: k.kod, ad: k.ad ?? '' });

// Formun düzenlediği alanlar: parça görünümünün programı da tek program okuması da (4077 a) bu biçimi taşır.
export type NcFormProgrami = Pick<ProsesNcProgrami,
  'id' | 'surum' | 'programKimligi' | 'revizyonKodu' | 'ad' | 'kontrol' | 'makine' | 'camYazilimi' | 'camDosyasi' | 'sifirNoktasi' | 'cevrimSuresiDk' | 'durum'
  | 'aciklama' | 'takimlar' | 'aparatlar'>;

function ilkDegerler(p: NcFormProgrami | null, revizyon: string | null): Degerler {
  if (p === null) {
    return {
      programKimligi: '', parca: null, revizyonKodu: revizyon ?? '', ad: '', kontrol: '', makine: null, camYazilimi: '', camDosyasi: '', sifirNoktasi: '', cevrimSuresiDk: '',
      durum: 'taslak', aciklama: '', takimlar: [], aparatlar: [],
    };
  }
  return {
    programKimligi: metin(p.programKimligi), parca: null, revizyonKodu: metin(p.revizyonKodu), ad: p.ad, kontrol: metin(p.kontrol),
    makine: p.makine === null ? null : { id: p.makine.id, kod: p.makine.kod, ad: '' },
    camYazilimi: metin(p.camYazilimi), camDosyasi: metin(p.camDosyasi), sifirNoktasi: metin(p.sifirNoktasi),
    cevrimSuresiDk: ondalik(p.cevrimSuresiDk), durum: p.durum, aciklama: metin(p.aciklama),
    takimlar: p.takimlar.map((t) => ({ tNo: t.tNo, kart: kartSecimi(t.kart), tutucu: metin(t.tutucu), cikintiMm: ondalik(t.cikintiMm), islem: metin(t.islem) })),
    aparatlar: p.aparatlar.map((a) => ({ kart: kartSecimi(a.kart), aciklama: metin(a.aciklama) })),
  };
}

const sayiYaz = (x: string): number | null => (x.trim() === '' ? null : Number(x.replace(',', '.')));
const sayiGecersiz = (x: string): boolean => x.trim() !== '' && !(Number(x.replace(',', '.')) > 0);

function dogrula(d: Degerler, parcaGerekli: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  // Eski yapılan eski kayıt kimliksiz kalabilir; sunucu aynı kuralı uygular (4077 a).
  if (d.programKimligi.trim() === '' && d.durum !== 'eski') h['programKimligi'] = 'Program kimliği boş olamaz.';
  if (parcaGerekli && d.parca === null) h['parca'] = 'Parça seçin.';
  if (sayiGecersiz(d.cevrimSuresiDk)) h['cevrimSuresiDk'] = 'Çevrim süresi sıfırdan büyük bir sayı olmalı.';
  d.takimlar.forEach((t, i) => {
    if (!/^T?[0-9]{1,4}$/i.test(t.tNo.trim())) h[`takimlar.${String(i)}.tNo`] = 'T ve en çok dört rakam (T12).';
    if (t.kart === null) h[`takimlar.${String(i)}.malzemeId`] = 'Takım kartı seçin.';
    if (sayiGecersiz(t.cikintiMm)) h[`takimlar.${String(i)}.cikintiMm`] = 'Sıfırdan büyük sayı.';
  });
  d.aparatlar.forEach((a, i) => { if (a.kart === null) h[`aparatlar.${String(i)}.malzemeId`] = 'Aparat kartı seçin.'; });
  return h;
}

// Program adı boşsa kimlik tezgâhtaki ad sayılır: çoğu tezgâhta numara ile dosya adı aynıdır.
function govdeKur(d: Degerler): Omit<NcProgramKaydetGovdesi, 'surum'> {
  return {
    programKimligi: d.programKimligi.trim() === '' ? null : d.programKimligi.trim(),
    revizyonKodu: d.revizyonKodu === '' ? null : d.revizyonKodu, ad: d.ad.trim() === '' ? d.programKimligi.trim() : d.ad,
    kontrol: d.kontrol === '' ? null : (d.kontrol as NcKontrolu), makineId: d.makine?.id ?? null,
    camYazilimi: d.camYazilimi, camDosyasi: d.camDosyasi, sifirNoktasi: d.sifirNoktasi, cevrimSuresiDk: sayiYaz(d.cevrimSuresiDk),
    durum: d.durum, aciklama: d.aciklama,
    takimlar: d.takimlar.map((t) => ({ tNo: t.tNo, malzemeId: t.kart?.id ?? 0, tutucu: t.tutucu, cikintiMm: sayiYaz(t.cikintiMm), islem: t.islem })),
    aparatlar: d.aparatlar.map((a) => ({ malzemeId: a.kart?.id ?? 0, aciklama: a.aciklama })),
  };
}

// Kayıt seçicisi etiketi ekrana çizmiyor ve dar satırda seçilen kodu kesiyor: etiket üstte; satırda seçilen kart kod ve adıyla altta yazılır.
function Alan({ etiket, secili, children }: { etiket: string; secili: SeciliKayit | null; children: ReactNode }) {
  return (
    <div className="tc-proses-form-secici">
      <span className="tc-proses-form-etiket" aria-hidden="true">{etiket}</span>
      {children}
      {secili !== null && <small className="tc-proses-mono">{secili.kod}{secili.ad === '' ? '' : ` · ${secili.ad}`}</small>}
    </div>
  );
}

// Yeni programın yeri (4077 a): rota operasyonu, ön rota (eBOM) operasyonu ya da yalnız parça (kütüphaneden eklenir, sonra seçilir).
// parcaSec: parça bilinmiyor, formda seçilir.
export interface NcHedefi {
  malzemeNo: number | null;
  operasyonId: number | null;
  onRota: { onRotaId: number; opNo: number } | null;
  baslik: string;
  parcaSec?: boolean;
}

interface Ozellikler {
  hedef: NcHedefi;
  // Düzenlenen program; null yeni program.
  program: NcFormProgrami | null;
  revizyonlar: readonly ProsesRevizyonu[];
  seciliRevizyon: string | null;
  kapat: () => void;
}

// NC/CAM programı formu (3800): program, takım listesi ve aparatlar tek kayıtta. Takım ve aparat kartı Malzemeler'den seçilir
// (Takımhane kütüphanesinin kartları); kopya kütüphane yoktur.
export function NcFormu({ program: canli, ...diger }: Ozellikler) {
  const { kayit, anahtar, yenile } = useAcilisFormu(canli);
  return <ProgramFormu key={anahtar} {...diger} program={kayit} yenile={yenile} />;
}

function ProgramFormu({ hedef, program, revizyonlar, seciliRevizyon, kapat, yenile }: Ozellikler & { yenile: (() => void) | undefined }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const parcaGerekli = program === null && hedef.parcaSec === true;
  const programiOku = () => { if (program !== null) void istemci.invalidateQueries({ queryKey: anahtarlar.ncProgram(program.id) }); };
  const form = useForm<Degerler, NcProgramYazmaCevabi>({
    ilk: ilkDegerler(program, seciliRevizyon),
    hataIletisi: 'NC programı kaydedilemedi.',
    dogrula: (d) => dogrula(d, parcaGerekli),
    kaydet: async (d) => {
      const govde = govdeKur(d);
      const malzemeNo = parcaGerekli ? d.parca?.id ?? null : hedef.malzemeNo;
      const cevap = await tekrarKorumaliGonder((deneme) => {
        const secenek = { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) };
        return program === null
          ? api.post<NcProgramYazmaCevabi>('/proses/nc-programlari/ekle', { malzemeNo, operasyonId: hedef.operasyonId, onRota: hedef.onRota, ...govde } satisfies NcProgramEkleGovdesi, secenek)
          : api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(program.id)}/kaydet`, { surum: program.surum, ...govde } satisfies NcProgramKaydetGovdesi, secenek);
      }, { istekKimligi });
      if (malzemeNo !== null) await istemci.invalidateQueries({ queryKey: anahtarlar.parca(malzemeNo) });
      programiOku();
      await istemci.invalidateQueries({ queryKey: anahtarlar.ncKutuphanesi() });
      return cevap;
    },
    basarili: () => { bildirim.bildir('tamam', 'NC programı kaydedildi.'); kapat(); },
    hatada: (h) => {
      if (!eskiSurumHatasiMi(h)) return;
      programiOku();
      if (hedef.malzemeNo !== null) void istemci.invalidateQueries({ queryKey: anahtarlar.parca(hedef.malzemeNo) });
    },
  });
  const d = form.degerler;
  const takimYaz = (i: number, yama: Partial<TakimSatiri>) => { form.degistir({ takimlar: d.takimlar.map((t, j) => (j === i ? { ...t, ...yama } : t)) }); };
  const aparatYaz = (i: number, yama: Partial<AparatSatiri>) => { form.degistir({ aparatlar: d.aparatlar.map((a, j) => (j === i ? { ...a, ...yama } : a)) }); };
  const sonrakiT = (): string => `T${String(Math.max(0, ...d.takimlar.map((t) => Number(t.tNo.replace(/\D/g, '')) || 0)) + 1)}`;

  return (
    <FormPenceresi acik kapat={kapat} baslik={program === null ? 'Yeni NC programı' : `${program.programKimligi ?? program.ad} düzenle`} form={form} {...(yenile ? { yenile } : {})}>
      <p className="tc-proses-not">{hedef.baslik}</p>
      <div className="tc-proses-form-iki">
        <Girdi etiket="Program kimliği" ipucu="Tezgâhtaki numara ya da dosya adı; bütün programlarda tekil" required {...form.alan('programKimligi')} />
        <Girdi etiket="Program adı" ipucu="Tezgâhtaki dosya adı; boşsa kimlik" {...form.alan('ad')} />
        {parcaGerekli && (
          <Alan etiket="Parça" secili={d.parca}>
            <MalzemeSecici etiket="Parça" deger={d.parca} sec={(k) => { form.degistir({ parca: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } }); }} />
            {form.hata('parca') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('parca')}</p>}
          </Alan>
        )}
        <Secim etiket="Teknik resim revizyonu" {...form.alan('revizyonKodu')}
          secenekler={[{ deger: '', baslik: TUM_REVIZYONLAR }, ...revizyonlar.map((r) => ({ deger: r.kod, baslik: `Rev ${r.kod}` }))]} />
        {/* Onay ayrı adımdır (3923 a): "Onaylı" yalnız onaylı programda seçenekte kalır; kaydedince onay düşer, program yeniden onay ister. */}
        <Secim etiket="Durum" value={d.durum} onChange={(o) => { form.degistir({ durum: o.target.value as NcDurumu }); }}
          ipucu={program?.durum === 'onayli' ? 'Kaydedince onay düşer; program yeniden onaylanır.' : undefined}
          secenekler={(Object.keys(NC_DURUM) as NcDurumu[]).filter((k) => k !== 'onayli' || program?.durum === 'onayli')
            .map((k) => ({ deger: k, baslik: NC_DURUM[k].metin }))} />
        <Secim etiket="Kontrol" {...form.alan('kontrol')} bosSecenek="Seçilmedi"
          secenekler={(Object.keys(NC_KONTROL) as NcKontrolu[]).map((k) => ({ deger: k, baslik: NC_KONTROL[k] }))} />
        <Alan etiket="Tezgâh" secili={null}>
          <MakineSecici etiket="Tezgâh" deger={d.makine} bosaltilabilir sec={(k) => { form.degistir({ makine: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } }); }} />
        </Alan>
        <Girdi etiket="CAM çevrim süresi (dk)" inputMode="decimal" {...form.alan('cevrimSuresiDk')} />
        <Girdi etiket="CAM yazılımı" {...form.alan('camYazilimi')} />
        <Girdi etiket="CAM dosya adı" ipucu="Dosyanın kendisi yüklenmez" {...form.alan('camDosyasi')} />
      </div>
      <Girdi etiket="Sıfır noktası" ipucu="Örnek: G54, üst yüzey merkezi (3B prob)" {...form.alan('sifirNoktasi')} />

      <fieldset className="tc-proses-form-liste">
        <legend>Takım listesi</legend>
        {d.takimlar.map((t, i) => (
          <div key={i} className="tc-proses-form-satir" role="group" aria-label={`Takım ${t.tNo || String(i + 1)}`}>
            <Girdi etiket="T no" value={t.tNo} onChange={(o) => { takimYaz(i, { tNo: o.target.value }); }} hata={form.hata(`takimlar.${String(i)}.tNo`)} />
            <Alan etiket="Takım kartı" secili={t.kart}>
              <MalzemeSecici etiket="Takım kartı" deger={t.kart} sec={(k) => { takimYaz(i, { kart: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } }); }} />
            </Alan>
            <Girdi etiket="Tutucu" value={t.tutucu} onChange={(o) => { takimYaz(i, { tutucu: o.target.value }); }} />
            <Girdi etiket="Çıkıntı (mm)" inputMode="decimal" value={t.cikintiMm} onChange={(o) => { takimYaz(i, { cikintiMm: o.target.value }); }} hata={form.hata(`takimlar.${String(i)}.cikintiMm`)} />
            <Girdi etiket="İşlem" value={t.islem} onChange={(o) => { takimYaz(i, { islem: o.target.value }); }} />
            <Dugme simge="trash" aria-label={`${t.tNo || 'Takım'} satırını sil`} onClick={() => { form.degistir({ takimlar: d.takimlar.filter((_, j) => j !== i) }); }} />
            {form.hata(`takimlar.${String(i)}.malzemeId`) !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata(`takimlar.${String(i)}.malzemeId`)}</p>}
          </div>
        ))}
        {form.hata('takimlar') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('takimlar')}</p>}
        <Dugme simge="plus" onClick={() => { form.degistir({ takimlar: [...d.takimlar, { tNo: sonrakiT(), kart: null, tutucu: '', cikintiMm: '', islem: '' }] }); }}>Takım ekle</Dugme>
      </fieldset>

      <fieldset className="tc-proses-form-liste">
        <legend>Bağlama ve aparat</legend>
        {d.aparatlar.map((a, i) => (
          <div key={i} className="tc-proses-form-satir" role="group" aria-label={`Aparat ${String(i + 1)}`}>
            <Alan etiket="Aparat kartı" secili={a.kart}>
              <MalzemeSecici etiket="Aparat kartı" tur="demirbas" deger={a.kart} sec={(k) => { aparatYaz(i, { kart: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } }); }} />
            </Alan>
            <Girdi etiket="Bağlama notu" value={a.aciklama} onChange={(o) => { aparatYaz(i, { aciklama: o.target.value }); }} />
            <Dugme simge="trash" aria-label={`Aparat ${String(i + 1)} satırını sil`} onClick={() => { form.degistir({ aparatlar: d.aparatlar.filter((_, j) => j !== i) }); }} />
            {form.hata(`aparatlar.${String(i)}.malzemeId`) !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata(`aparatlar.${String(i)}.malzemeId`)}</p>}
          </div>
        ))}
        {form.hata('aparatlar') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('aparatlar')}</p>}
        <Dugme simge="plus" onClick={() => { form.degistir({ aparatlar: [...d.aparatlar, { kart: null, aciklama: '' }] }); }}>Aparat ekle</Dugme>
      </fieldset>
      <CokSatir etiket="Not" {...form.alan('aciklama')} />
    </FormPenceresi>
  );
}

// "Eski olarak işaretle" bütün kaydı aynı alanlarla, yalnız durumu değiştirerek yazar (kaydet tam kayıt ister).
export function eskiGovdesi(p: NcFormProgrami): NcProgramKaydetGovdesi {
  return { surum: p.surum, ...govdeKur(ilkDegerler(p, null)), durum: 'eski' };
}
