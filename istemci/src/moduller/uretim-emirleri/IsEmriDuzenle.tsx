import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimDurumuCevabi, AdimliEmirAyrintisi, AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { MakinelerCevabi, OperasyonTipleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, IsaretKutusu, Pencere, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { adimDurumuUcu } from './adim-durumu.ts';
import { gecerliStatu } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { isAdi } from './dal-gruplari.ts';
import { DuzenleNotu, KilitliAlan } from './KilitliAlan.tsx';
import { fasonMu } from './UretimYerleri.tsx';

type IsEmri = AdimliEmirAyrintisi['isEmirleri'][number];
// is: ad, tür ve süreler (adim-yaz); makine: ana makine ve öteki makineler (duzenle).
export interface IsEmriYetkisi { is: boolean; makine: boolean }
export const isEmriYetkisi = (islemler: readonly string[]): IsEmriYetkisi => ({
  is: islemler.includes('uretim-emirleri.adim-yaz'), makine: islemler.includes('uretim-emirleri.duzenle'),
});
const YETKISIZ = 'Bu alanı değiştirme yetkiniz yok.';
const ACIK = { is: null, tur: null, makine: null, adaylar: null };
export const isEmriKilitleri = (emir: AdimliEmirAyrintisi, opNo: number) => emir.kilitler?.isEmirleri.find((k) => k.opNo === opNo) ?? ACIK;

const sureMetni = (s: string | null) => (s === null ? '' : String(Number(s)));
const sureDegeri = (m: string) => (m.trim() === '' ? null : m.trim().replace(',', '.'));

// 4549, 4710: iş emrinin düzenlenmesi. Her alan görünür; değişmeyen alan sunucunun kilit nedeniyle salt okunurdur. Makineler: ana makine ve aynı
// istasyonda işi yapabilen ötekiler; terminal işi onlarda da gösterir, hangisinde başlatılırsa ana makine o olur. Kişi adayları bu pencerede
// görünmez, kayıtta korunur. Yazılar sırayla gider, her biri sonraki sürümü verir.
export function IsEmriDuzenle({ emir, isEmri, yetki, kapat, degisti }: {
  emir: AdimliEmirAyrintisi; isEmri: IsEmri; yetki: IsEmriYetkisi; kapat: () => void;
  // Emri okuyan üst modülün (Reçete ve Rota) önbelleği yenilensin.
  degisti?: () => void;
}) {
  const no = isEmriNumarasi(emir.emirNo, isEmri.opNo);
  const fason = fasonMu(isEmri);
  const sunucu = isEmriKilitleri(emir, isEmri.opNo);
  // Emrin ya da işin bütünü kapalıysa neden bir kez, üstte yazılır.
  const kapali = sunucu.is !== null && sunucu.adaylar !== null;
  const tekNeden = kapali && sunucu.is === sunucu.adaylar ? sunucu.is : null;
  const basladi = tekNeden === null ? sunucu.is : null;
  const k = {
    is: sunucu.is ?? (yetki.is ? null : YETKISIZ), tur: sunucu.tur ?? (yetki.is ? null : YETKISIZ),
    makine: sunucu.makine ?? (yetki.makine ? null : YETKISIZ), adaylar: sunucu.adaylar ?? (yetki.makine ? null : YETKISIZ),
  };
  const neden = (x: string | null) => (x === tekNeden || x === basladi ? null : x);
  const istasyonId = isEmri.istasyon?.id ?? null;
  const makineler = useQuery({
    queryKey: ['istasyonlar', 'makineler', istasyonId],
    enabled: k.makine === null || (istasyonId !== null && k.adaylar === null),
    queryFn: () => api.get<MakinelerCevabi>(istasyonId === null ? '/makineler' : `/makineler?istasyonId=${String(istasyonId)}`),
  });
  const tipler = useQuery({ queryKey: ['istasyonlar', 'operasyon-tipleri'], enabled: k.tur === null, queryFn: () => api.get<OperasyonTipleriCevabi>('/operasyon-tipleri') });
  const durum = useQuery({
    queryKey: anahtarlar.adimDurumu(emir.id), enabled: k.is === null && !fason, retry: false,
    queryFn: () => api.get<AdimDurumuCevabi>(adimDurumuUcu(emir.id)),
  });
  const adim = durum.data?.adimlar.find((a) => a.opNo === isEmri.opNo);
  const terminalde = k.is === null && adim !== undefined && !adim.fason && (adim.terminal === undefined ? gecerliStatu(adim) !== 'yayin' : adim.terminal === 'gonderildi');

  const ilk = { ad: isEmri.ad, tip: String(isEmri.tip.id), ayar: sureMetni(isEmri.ayarSuresiDk), birim: sureMetni(isEmri.birimSureDk) };
  const ilkBirincil = isEmri.kaynak?.tur === 'makine' ? String(isEmri.kaynak.id) : '';
  const ilkAdaylar = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'makine' ? [a.kaynak.id] : []));
  // Yalnız dokunulan alan tutulur: yazılardan biri geçip sonraki reddedilirse emir yeniden okunur, dokunulmayan alan yeni değerini alır.
  const [yazilan, setYazilan] = useState<Partial<typeof ilk>>({});
  const [birincilYazilan, setBirincil] = useState<string | null>(null);
  const [adaylarYazilan, setAdaylar] = useState<number[] | null>(null);
  const is = { ...ilk, ...yazilan };
  const yaz = (x: Partial<typeof ilk>) => { setYazilan((o) => ({ ...o, ...x })); };
  const birincil = birincilYazilan ?? ilkBirincil;
  const adaylar = birincil === '' ? [] : (adaylarYazilan ?? ilkAdaylar).filter((m) => String(m) !== birincil);
  const isFarki = {
    ...(k.is === null && is.ad.trim() !== ilk.ad ? { ad: is.ad.trim() } : {}),
    ...(k.tur === null && is.tip !== ilk.tip ? { operasyonTipiId: Number(is.tip) } : {}),
    ...(k.is === null && is.ayar !== ilk.ayar ? { ayarSuresiDk: sureDegeri(is.ayar) } : {}),
    ...(k.is === null && is.birim !== ilk.birim ? { birimSureDk: sureDegeri(is.birim) } : {}),
  };
  const isDegisti = Object.keys(isFarki).length > 0;
  const birincilDegisti = k.makine === null && birincil !== ilkBirincil;
  const adaylarDegisti = k.adaylar === null && birincil !== '' && !(adaylar.length === ilkAdaylar.length && adaylar.every((m) => ilkAdaylar.includes(m)));
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kaydet = useMutation({
    mutationFn: async () => {
      let surum = emir.surum;
      const gonder = async (yol: string, govde: object) => {
        const c = await api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/${yol}`, { opNo: isEmri.opNo, ...govde, surum }, { istekKimligi: yeniIstekKimligi() });
        surum = c.emir.surum;
        istemci.setQueryData(anahtarlar.adimli(emir.id), c);
      };
      if (isDegisti) await gonder('is-emri-duzenle', isFarki);
      // 4639: "Seçilmedi" makineyi kaldırır, istasyon kalır (sunucu makine adaylarını da düşürür).
      if (birincilDegisti) await gonder('adim-kaynagi', { kaynak: birincil === '' ? null : { tur: 'makine', id: Number(birincil) } });
      if (adaylarDegisti) {
        const kisiler = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'kisi' ? [{ tur: 'kisi' as const, id: a.kaynak.id }] : []));
        await gonder('adim-adaylari', { adaylar: [...adaylar.map((id) => ({ tur: 'makine' as const, id })), ...kisiler] });
      }
    },
    onSuccess: () => { bildir('tamam', `${no} kaydedildi.`); kapat(); },
    onSettled: () => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      degisti?.();
    },
  });
  // 4722: istasyonu boş işte (bölünen partinin ilk işi, rework) bütün istasyonların makineleri gelir; seçilen makine istasyonu da yazar.
  const liste = (makineler.data?.makineler ?? []).filter((m) => (m.aktif && (istasyonId !== null || m.istasyonId !== null)) || String(m.id) === ilkBirincil);
  const digerleri = liste.filter((m) => m.aktif && String(m.id) !== birincil);
  const tipListesi = (tipler.data?.operasyonTipleri ?? []).filter((t) => t.aktif || String(t.id) === ilk.tip);
  const kisi = isEmri.kaynak?.tur === 'kisi' ? isEmri.kaynak.ad : null;
  const makineIpucu = birincil !== '' ? (istasyonId === null ? 'İş bu makinenin istasyonuna yazılır ve onun terminaline gider.' : 'Plan ve süre bu makineye göredir.')
    : kisi !== null ? `İş şu an ${kisi} adına; makine seçerseniz o makineye geçer.`
      : istasyonId === null ? 'İşin istasyonu yok, terminale gitmez. Makine seçince istasyonu da yazılır.' : 'İş istasyonun bütün makinelerinde sıradaki iştir; hangisinde başlarsa makine o olur.';
  const bugunku = isEmri.kaynak === null ? 'Seçilmedi' : [isEmri.kaynak.kod, isEmri.kaynak.ad].filter(Boolean).join(' · ');
  const suresiz = fason || isEmri.kontrolDisi === true;
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${isAdi(isEmri, isEmri.ad)} · ${no}`}
      alt={kapali ? <Dugme onClick={kapat}>Kapat</Dugme> : (
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={() => { kaydet.mutate(); }} yukleniyor={kaydet.isPending}
            disabled={is.ad.trim() === '' || !(isDegisti || birincilDegisti || adaylarDegisti)}>Kaydet</Dugme>
        </>
      )}>
      <div className="tc-ed">
        {tekNeden !== null && <DuzenleNotu>{tekNeden}</DuzenleNotu>}
        {basladi !== null && <DuzenleNotu>{basladi} Ad, tür, süre ve ana makine değişmez{kapali ? '.' : '; yalnız öteki makineler değişir.'}</DuzenleNotu>}
        {terminalde && <DuzenleNotu simge="alert">Bu iş terminale gönderildi. Kaydedince terminaldeki ad ve süre de değişir.</DuzenleNotu>}
        <FormIzgara>
          <FormHucre genislik="yarim">
            {k.is !== null ? <KilitliAlan etiket="Ad" deger={ilk.ad} neden={neden(k.is)} /> : (
              <Girdi etiket="Ad" value={is.ad} maxLength={80} onChange={(e) => { yaz({ ad: e.target.value }); }} hata={is.ad.trim() === '' ? 'Ad boş olamaz.' : undefined} />
            )}
          </FormHucre>
          <FormHucre genislik="yarim">
            {k.tur !== null ? <KilitliAlan etiket="Operasyon türü" deger={`${isEmri.tip.kod} · ${isEmri.tip.ad}`} neden={neden(k.tur)} /> : (
              <Secim etiket="Operasyon türü" value={is.tip} onChange={(e) => { yaz({ tip: e.target.value }); }}
                secenekler={tipListesi.map((t) => ({ deger: String(t.id), baslik: `${t.kod} · ${t.ad}` }))} />
            )}
          </FormHucre>
          {!suresiz && ([['ayar', 'Ayar süresi (dk)'], ['birim', 'Birim süre (dk)']] as const).map(([alan, etiket]) => (
            <FormHucre key={alan} genislik="kisa">
              {k.is !== null ? <KilitliAlan etiket={etiket} deger={ilk[alan] || null} neden={neden(k.is)} /> : (
                <Girdi etiket={etiket} inputMode="decimal" value={is[alan]} onChange={(e) => { yaz({ [alan]: e.target.value }); }} />
              )}
            </FormHucre>
          ))}
        </FormIzgara>
        {fason ? (
          <FormBolumu baslik="Fason firma">
            <FormIzgara><FormHucre genislik="yarim"><KilitliAlan etiket="Firma" deger={isEmri.kaynak?.ad ?? 'Seçilmedi'} neden={neden(k.makine)} /></FormHucre></FormIzgara>
          </FormBolumu>
        ) : (
          <FormBolumu baslik="Makineler" aciklama={isEmri.istasyon === null ? 'İstasyonsuz iş emri' : `${isEmri.istasyon.ad} istasyonu`}>
            {makineler.isPending && makineler.isFetching && <DurumKutusu durum="yukleniyor" />}
            {makineler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(makineler.error, 'Makineler alınamadı.')} yenile={() => { void makineler.refetch(); }} />}
            <FormIzgara>
              <FormHucre genislik="yarim">
                {k.makine !== null
                  ? <KilitliAlan etiket="Ana makine" deger={bugunku} neden={neden(k.makine)} /> : (
                    <Secim etiket="Ana makine" value={birincil} onChange={(e) => { setBirincil(e.target.value); }} bosSecenek={istasyonId === null ? 'Seçilmedi' : 'Seçilmedi (bütün istasyon)'}
                      secenekler={liste.map((m) => ({ deger: String(m.id), baslik: `${m.kod} · ${m.ad}` }))} ipucu={makineIpucu} />
                  )}
              </FormHucre>
              {k.adaylar === null && istasyonId !== null && (
                <FormHucre genislik="yarim">
                  <fieldset className="tc-ed-adaylar">
                    <legend>İşi yapabilen öteki makineler</legend>
                    {makineler.isSuccess && digerleri.length === 0 && <p className="tc-ed-kucuk">Bu istasyonda başka makine yok.</p>}
                    {digerleri.map((m) => (
                      <IsaretKutusu key={m.id} etiket={`${m.kod} · ${m.ad}`} checked={adaylar.includes(m.id)} disabled={birincil === ''}
                        onChange={(e) => { setAdaylar(e.target.checked ? [...adaylar, m.id] : adaylar.filter((x) => x !== m.id)); }} />
                    ))}
                    {digerleri.length > 0 && <p className="tc-ed-kucuk">{birincil === '' ? 'Önce ana makineyi seçin.' : 'İş bu makinelerin terminalinde de görünür; hangisinde başlarsa ana makine o olur.'}</p>}
                  </fieldset>
                </FormHucre>
              )}
            </FormIzgara>
          </FormBolumu>
        )}
        {kaydet.isError && <p className="tc-ed-hata" role="alert"><Simge ad="x" /> Kaydedilmedi: {hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
      </div>
    </Pencere>
  );
}
