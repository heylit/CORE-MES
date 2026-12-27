import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { AtamaTuru, KisiIsMerkezleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Girdi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AranabilirSecim } from './AranabilirSecim.tsx';
import { Ekipler } from './Ekipler.tsx';
import { DUZEY_SECENEKLERI, duzeyMetni } from './duzey.ts';
import { SatirHatasi, SecimHucresi } from './Hucreler.tsx';
import { CikarOnayi } from './KisiPaneli.tsx';
import { aramayaUyar } from './ListeAraclari.tsx';
import { SecimKutusu, TopluCubuk } from './TopluCubuk.tsx';
import { istasyonSecenekleri, kisileriBirlestir, kisininMerkezi, merkezRengi, yuzdeMetni, type KisiAtamasi, type KisiOzeti } from './tesis.ts';
import { TAKVIM_ANAHTARI, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';

const ATAMA_YOLU: Record<AtamaTuru, (id: number) => string> = {
  istasyon: (id) => `/istasyonlar/${id}/kisiler`,
  makine: (id) => `/makineler/${id}/kisiler`,
  ekip: (id) => `/ekipler/${id}/uyeler`,
};

// Sözleşmedeki TEZGAH_SINIRI_EN_COK ile aynı; istemci sözleşmeden değer ithal etmez.
const TEZGAH_SINIRI_EN_COK = 20;

const IK_YENI_KISI = '/ik/personel?yeni=1';

// Toplu komutun reddi kapsam dışı kişileri ayrıntıda taşır; komut hepsini ya da hiçbirini yazar.
function reddedilenKisiler(hata: unknown): number[] {
  if (!(hata instanceof ApiHatasi)) return [];
  const ayrinti = hata.govde.ayrinti as Record<string, unknown> | null | undefined;
  const liste = typeof ayrinti === 'object' && ayrinti !== null ? ayrinti['kisiIdleri'] : undefined;
  return Array.isArray(liste) ? liste.filter((x): x is number => typeof x === 'number') : [];
}
const YOK = 'yok';

const basHarfler = (ad: string) => ad.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toLocaleUpperCase('tr-TR')).join('');

// yazabilir kişi atamasını, yetkinlikYazabilir yetkinliği düzenler (3165 a: iki ayrı eylem).
function PersonelKarti({ k, v, y, yazabilir, yetkinlikYazabilir, kisitYazabilir, kendisi, vardiyaYazabilir, renk, cokVardiyali, secim, reddedildi }: {
  k: KisiOzeti; v: TesisVerisi; y: TesisYaz; yazabilir: boolean; yetkinlikYazabilir: boolean; kisitYazabilir: boolean; kendisi: boolean; vardiyaYazabilir: boolean; renk: string;
  cokVardiyali: boolean; secim: { secili: boolean; degistir: (secili: boolean) => void } | null; reddedildi: boolean;
}) {
  const istemci = useQueryClient();
  // Kişinin vardiyası vardiya modülünün ucudur; cevap takvimin tamamıdır ve iki ekranın ortak anahtarına yazılır.
  const vy = useMutation({
    mutationFn: (vardiyaId: number | null) => api.post<TakvimCevabi>(`/kisi-vardiyalari/${k.id}/belirle`, { vardiyaId }),
    onSuccess: (t) => { istemci.setQueryData(TAKVIM_ANAHTARI, t); },
  });
  const [hedef, hedefYaz] = useState('');
  const [yuzde, yuzdeYaz] = useState('100');
  const [cikarilan, cikarilanYaz] = useState<KisiAtamasi | null>(null);
  // Kısıt kişi başına okunur; yalnız yazabilen görür (uç kişinin kendisine, kişi atayana ya da arkon.amir taşıyana açıktır).
  // Kişi kendi kısıtını görür ama değiştiremez (245 a); amir başkasınınkini değiştirir (252 a).
  const kisit = useQuery({
    queryKey: anahtarlar.kisiKisiti(k.id),
    queryFn: () => api.get<KisiIsMerkezleriCevabi>(`/kisi-is-merkezleri/${k.id}`),
    enabled: kisitYazabilir,
  });
  const satir = `kisi:${k.id}`;
  const kapali = !yazabilir || y.mesgul;
  const yKapali = !yetkinlikYazabilir || y.mesgul;
  const yetkinlik = v.yetkinlikler?.find((x) => x.kisiId === k.id);
  const yetkin = yetkinlik?.istasyonIdleri ?? [];
  // Karar 146 a: geçerlilik bitişi ve dayanak çipin düzenle düğmesiyle girilir; süresi dolan yetkinlik iş başlatmaz.
  // Aynı düzenleyici ayar yetkinliğine de yazar (1303 a); yalnız uç yolu ve başlık değişir.
  const [duzenlenen, duzenlenenYaz] = useState<{ yol: string; baslik: string; bitis: string; dayanak: string; duzey?: string; surum: number } | null>(null);
  const ayrinti = (istasyonId: number) => yetkinlik?.ayrintilar.find((a) => a.istasyonId === istasyonId);
  const ayrintiKaydet = () => {
    if (duzenlenen === null) return;
    y.gonder({
      yol: duzenlenen.yol,
      govde: { gecerlilikBitis: duzenlenen.bitis || null, dayanak: duzenlenen.dayanak || null, surum: duzenlenen.surum,
        ...(duzenlenen.duzey === undefined ? {} : { duzey: duzenlenen.duzey === '' ? null : Number(duzenlenen.duzey) }) },
      satir,
    });
    duzenlenenYaz(null);
  };
  const adi = (a: KisiAtamasi) => {
    if (a.tur === 'istasyon') { const i = v.istasyonlar.find((x) => x.id === a.hedefId); return i ? `${i.kod} istasyonu` : 'istasyon'; }
    if (a.tur === 'makine') { const m = v.makineler.find((x) => x.id === a.hedefId); return m ? `${m.kod} makinesi` : 'makine'; }
    const e = v.ekipler?.find((x) => x.id === a.hedefId); return e ? `${e.ad} ekibi` : 'ekip';
  };
  // Yüzlerce hedefte düz liste kaydırarak aranıyordu (kart #1296): seçici aranır, istasyonlar iş merkezine göre, makineler ve ekipler ayrı gruptadır.
  const istasyonlar = istasyonSecenekleri(v.merkezler, v.istasyonlar);
  // 3616: istasyon ve makine yalnız kişinin yetkin olduğu hedeflerden seçilir (sunucu da reddeder). Yetkinliği süresi dolmuş istasyon listede
  // yoktur. Makinede kayıt varsa (başka kişide de) yalnız kaydı olan kişi seçer; kayıtsız makine istasyon yetkinliğiyle açıktır (563 c).
  const makineYetkin = yetkinlik?.makineIdleri ?? [];
  const makineYetkinSet = new Set(makineYetkin);
  const gecerliYetkin = new Set((yetkinlik?.ayrintilar ?? []).filter((a) => a.gecerli).map((a) => a.istasyonId));
  const makineKayitli = new Set((v.yetkinlikler ?? []).flatMap((x) => x.makineIdleri));
  const hedefler = [
    ...istasyonlar.filter((i) => gecerliYetkin.has(Number(i.deger))).map((i) => ({ ...i, deger: `istasyon:${i.deger}`, baslik: `İstasyon ${i.baslik}` })),
    ...v.makineler.filter((m) => m.aktif && m.istasyonId !== null && gecerliYetkin.has(m.istasyonId) && (!makineKayitli.has(m.id) || makineYetkinSet.has(m.id)))
      .map((m) => ({ deger: `makine:${m.id}`, baslik: `Makine ${m.kod} ${m.ad}`, grup: 'Makineler' })),
    ...(v.ekipler ?? []).filter((e) => e.aktif).map((e) => ({ deger: `ekip:${e.id}`, baslik: `Ekip ${e.kod} ${e.ad}`, grup: 'Ekipler' })),
  ];
  const yetkinlikYaz = (idler: number[]) => y.gonder({ yol: `/kisi-yetkinlikleri/${k.id}/belirle`, govde: { istasyonIdleri: idler }, satir });
  // 563 c: kişinin baktığı makineler yalnız yetkin olduğu istasyonlardan seçilir; istasyon yetkinliği kalkınca sunucu bunları da kaldırır.
  const makineYaz = (idler: number[]) => y.gonder({ yol: `/kisi-yetkinlikleri/${k.id}/makineler/belirle`, govde: { makineIdleri: idler }, satir });
  const makineSecenekleri = v.makineler.filter((m) => m.aktif && m.istasyonId !== null && yetkin.includes(m.istasyonId) && !makineYetkin.includes(m.id))
    .map((m) => ({ deger: String(m.id), baslik: `${m.kod} ${m.ad}`, grup: v.istasyonlar.find((i) => i.id === m.istasyonId)?.kod ?? 'İstasyon' }));
  const enCok = yetkinlik?.enCok ?? null;
  // 1303 a: ayar yetkinliği makine bazındadır ve çalışma yetkinliğinden bağımsızdır; istasyon seçilirse sunucu bütün aktif makinelerini ekler.
  const ayar = yetkinlik?.ayar ?? [];
  const ayarIdleri = ayar.map((a) => a.makineId);
  const ayarYaz = (govde: { makineIdleri: number[]; istasyonIdleri?: number[] }) => y.gonder({ yol: `/kisi-yetkinlikleri/${k.id}/ayar/belirle`, govde, satir });
  const ayarSecenekleri = [
    ...v.makineler.filter((m) => m.aktif && !ayarIdleri.includes(m.id))
      .map((m) => ({ deger: `makine:${m.id}`, baslik: `${m.kod} ${m.ad}`, grup: v.istasyonlar.find((i) => i.id === m.istasyonId)?.kod ?? 'İstasyonsuz' })),
    ...istasyonlar.map((i) => ({ ...i, deger: `istasyon:${i.deger}`, baslik: `${i.baslik} (bütün makineleri)` })),
  ];
  const ayarEkle = (d: string) => {
    const [tur, id] = d.split(':');
    if (tur === 'makine') ayarYaz({ makineIdleri: [...ayarIdleri, Number(id)] });
    if (tur === 'istasyon') ayarYaz({ makineIdleri: ayarIdleri, istasyonIdleri: [Number(id)] });
  };
  const ata = () => {
    const [tur, id] = hedef.split(':') as [AtamaTuru, string];
    y.gonder({ yol: `${ATAMA_YOLU[tur](Number(id))}/ata`, govde: { kisiId: k.id, yuzde: yuzde.replace(',', '.') }, satir });
    hedefYaz('');
  };
  const vardiya = v.takvim?.kisiVardiyalari.find((x) => x.kisiId === k.id)?.vardiyaId ?? null;
  const vardiyalar: TakvimCevabi['vardiyalar'] = v.takvim?.vardiyalar ?? [];
  const kisitli = kisit.data?.isMerkeziIdleri ?? [];

  return (
    <article className="tc-ist-kisi" aria-label={k.ad}>
      <span className={`tc-ist-avatar ${renk}`} aria-hidden="true">{basHarfler(k.ad)}</span>
      <div className="tc-ist-kisi-govde">
        <div className="tc-ist-kisi-bas">
          {secim && <SecimKutusu etiket={`${k.ad} seç`} secili={secim.secili} degistir={secim.degistir} />}
          <b>{k.ad}</b>
          {!k.aktif && <small className="tc-ist-ipucu">pasif</small>}
          <GecmisDugmesi kayitlar={[
            { tablo: 'kisi_is_merkezi', anahtar: { kisi_id: k.id } },
            { tablo: 'istasyonlar_kisi_tezgah_siniri', anahtar: { kisi_id: k.id } },
          ]} />
          {v.takvim && (
            <label className="tc-ist-kisi-alan">
              <span>Vardiya</span>
              <select className="tc-alan-kutu tc-ist-hucre" aria-label={`${k.ad} vardiyası`} value={vardiya ?? ''} disabled={!vardiyaYazabilir || vy.isPending}
                onChange={(o) => vy.mutate(o.target.value ? Number(o.target.value) : null)}>
                <option value="">Bütün vardiyalar</option>
                {vardiyalar.filter((x) => x.aktif || x.id === vardiya).map((x) => <option key={x.id} value={x.id}>{x.ad} {x.baslangic}-{x.bitis}</option>)}
              </select>
            </label>
          )}
          {/* 1950: vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında sayılır; birden çok vardiyada bu çoğu zaman bir eksikliktir. */}
          {v.takvim && vardiya === null && cokVardiyali && <Rozet ton="uyari">Her vardiyada sayılıyor, vardiya seçin</Rozet>}
          {reddedildi && <Rozet ton="hata">Yetkin yok, vardiyası değişmedi</Rozet>}
        </div>
        <div className="tc-ist-kisi-satir">
          <span className="tc-ist-kisi-etiket">Atama</span>
          <span className="tc-ist-cipler">
            {k.atamalar.length === 0 && <small className="tc-ist-ipucu">Atanmamış</small>}
            {k.atamalar.map((a) => (
              <span key={`${a.tur}${a.hedefId}`} className="tc-ist-cip">
                {adi(a)} {yuzdeMetni(a.yuzde)}{a.baslayacak ? ' (başlayacak)' : ''}
                {yazabilir && (
                  <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${adi(a)} atamasını kaldır`} disabled={kapali}
                    onClick={() => cikarilanYaz(a)}>
                    <Simge ad="x" boyut="k" />
                  </button>
                )}
              </span>
            ))}
            {yazabilir && v.yetkinlikler && gecerliYetkin.size === 0 && (
              <small className="tc-ist-ipucu">Atamak için önce yetkinlik ekleyin: istasyon ve makine yalnız yetkin olunanlardan seçilir.</small>
            )}
            {yazabilir && (
              <span className="tc-ist-ata-satir">
                <AranabilirSecim etiket={`${k.ad} için atanacak yer`} tur="hedef" deger={hedef} yerTutucu="+ Ata…" secenekler={hedefler} sec={hedefYaz} disabled={kapali} />
                {hedef !== '' && (
                  <>
                    <input className="tc-alan-kutu tc-ist-hucre tc-ist-sayi" aria-label={`${k.ad} iş payı (%)`} title="Kişinin toplam iş payı %100'ü geçemez." inputMode="decimal" value={yuzde} onChange={(o) => yuzdeYaz(o.target.value)} />
                    <Dugme simge="check" disabled={kapali} onClick={ata}>Ata</Dugme>
                  </>
                )}
              </span>
            )}
          </span>
        </div>
        <div className="tc-ist-kisi-satir">
          <span className="tc-ist-kisi-etiket">Yetkinlik</span>
          <span className="tc-ist-cipler" role="group" aria-label={`${k.ad} yetkinliği`}>
            {v.yetkinlikler === null && <small className="tc-ist-ipucu">Alınamadı</small>}
            {/* Her istasyon için düğme yüzlerce düğme demekti (kart #1296): kişinin istasyonları çip, yenisi aranarak eklenir. */}
            {v.yetkinlikler && yetkin.length === 0 && <small className="tc-ist-ipucu">Yetkinlik girilmemiş</small>}
            {v.istasyonlar.filter((i) => yetkin.includes(i.id)).map((i) => { const a = ayrinti(i.id); return (
              <span key={i.id} className="tc-ist-cip tc-ist-cip-duzeyli" title={a?.dayanak ? `${i.ad}: ${a.dayanak}` : i.ad}>
                <span className="tc-ist-mono">{i.kod}</span>{!i.aktif && ' (pasif)'}
                {a && <small className={a.gozetimle ? 'tc-ist-gozetim-cip' : 'tc-ist-ipucu'}> · {duzeyMetni(a)}</small>}
                {a?.gecerlilikBitis && (a.gecerli ? ` · ${a.gecerlilikBitis} bitiş` : <span className="tc-ist-dal-uyari"> süresi doldu ({a.gecerlilikBitis})</span>)}
                {yetkinlikYazabilir && (
                  <span className="tc-ist-cip-dugmeler">
                    {a && (
                      <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${i.kod} yetkinliğinin düzeyi, bitişi ve dayanağı`} disabled={yKapali}
                        onClick={() => duzenlenenYaz({
                          yol: `/kisi-yetkinlikleri/${k.id}/istasyonlar/${i.id}/ayrinti`, baslik: i.kod, bitis: a.gecerlilikBitis ?? '', dayanak: a.dayanak ?? '',
                          duzey: a.duzey === null ? '' : String(a.duzey), surum: a.surum,
                        })}>
                        <Simge ad="edit" boyut="k" />
                      </button>
                    )}
                    <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${i.kod} yetkinliğini kaldır`} disabled={yKapali || !v.yetkinlikler}
                      onClick={() => yetkinlikYaz(yetkin.filter((x) => x !== i.id))}>
                      <Simge ad="x" boyut="k" />
                    </button>
                  </span>
                )}
              </span>
            ); })}
            {yetkinlikYazabilir && v.yetkinlikler && (
              <AranabilirSecim etiket={`${k.ad} için yetkinlik ekle`} tur="istasyon" deger="" yerTutucu="+ Yetkinlik…" disabled={yKapali}
                secenekler={istasyonlar.filter((i) => !yetkin.includes(Number(i.deger)))} sec={(d) => { if (d !== '') yetkinlikYaz([...yetkin, Number(d)]); }} />
            )}
          </span>
        </div>
        {v.yetkinlikler && (yetkin.length > 0 || makineYetkin.length > 0 || enCok !== null) && (
          <div className="tc-ist-kisi-satir">
            <span className="tc-ist-kisi-etiket">Baktığı makineler</span>
            <span className="tc-ist-cipler" role="group" aria-label={`${k.ad} makine yetkinliği`}>
              {makineYetkin.length === 0 && <small className="tc-ist-ipucu">Makine seçilmemiş: plan istasyon yetkinliğine bakar</small>}
              {v.makineler.filter((m) => makineYetkin.includes(m.id)).map((m) => (
                <span key={m.id} className="tc-ist-cip" title={m.ad}>
                  <Simge ad="cpu" boyut="k" /> <span className="tc-ist-mono">{m.kod}</span>{!m.aktif && ' (pasif)'}
                  {yetkinlikYazabilir && (
                    <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${m.kod} makine yetkinliğini kaldır`} disabled={yKapali}
                      onClick={() => makineYaz(makineYetkin.filter((x) => x !== m.id))}>
                      <Simge ad="x" boyut="k" />
                    </button>
                  )}
                </span>
              ))}
              {yetkinlikYazabilir && makineSecenekleri.length > 0 && (
                <AranabilirSecim etiket={`${k.ad} için makine ekle`} tur="makine" deger="" yerTutucu="+ Makine…" disabled={yKapali}
                  secenekler={makineSecenekleri} sec={(d) => { if (d !== '') makineYaz([...makineYetkin, Number(d)]); }} />
              )}
              <label className="tc-ist-kisi-alan">
                <span>Aynı anda en çok</span>
                <select className="tc-alan-kutu tc-ist-hucre" aria-label={`${k.ad} aynı anda en çok tezgâh`} value={enCok ?? ''} disabled={yKapali}
                  onChange={(o) => y.gonder({ yol: `/kisi-yetkinlikleri/${k.id}/tezgah-siniri`, govde: { enCok: o.target.value ? Number(o.target.value) : null }, satir })}>
                  <option value="">Sınırsız</option>
                  {Array.from({ length: TEZGAH_SINIRI_EN_COK }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} tezgâh</option>)}
                </select>
              </label>
            </span>
          </div>
        )}
        {v.yetkinlikler && (
          <div className="tc-ist-kisi-satir">
            <span className="tc-ist-kisi-etiket">Ayar yapabildiği makineler</span>
            <span className="tc-ist-cipler" role="group" aria-label={`${k.ad} ayar yetkinliği`}>
              {ayar.length === 0 && <small className="tc-ist-ipucu">Ayar yetkinliği girilmemiş</small>}
              {ayar.map((a) => { const m = v.makineler.find((x) => x.id === a.makineId); const kod = m?.kod ?? `#${a.makineId}`; return (
                <span key={a.makineId} className="tc-ist-cip" title={a.dayanak ? `${m?.ad ?? kod}: ${a.dayanak}` : m?.ad}>
                  <Simge ad="tool" boyut="k" /> <span className="tc-ist-mono">{kod}</span>{m && !m.aktif && ' (pasif)'}
                  {a.gecerlilikBitis && (a.gecerli ? ` · ${a.gecerlilikBitis} bitiş` : <span className="tc-ist-dal-uyari"> süresi doldu ({a.gecerlilikBitis})</span>)}
                  {yetkinlikYazabilir && (
                    <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${kod} ayar yetkinliğinin bitişi ve dayanağı`} disabled={yKapali}
                      onClick={() => duzenlenenYaz({
                        yol: `/kisi-yetkinlikleri/${k.id}/ayar/${a.makineId}/ayrinti`, baslik: `${kod} ayar`, bitis: a.gecerlilikBitis ?? '', dayanak: a.dayanak ?? '', surum: a.surum,
                      })}>
                      <Simge ad="edit" boyut="k" />
                    </button>
                  )}
                  {yetkinlikYazabilir && (
                    <button type="button" className="tc-ist-cip-sil" aria-label={`${k.ad}: ${kod} ayar yetkinliğini kaldır`} disabled={yKapali}
                      onClick={() => ayarYaz({ makineIdleri: ayarIdleri.filter((x) => x !== a.makineId) })}>
                      <Simge ad="x" boyut="k" />
                    </button>
                  )}
                </span>
              ); })}
              {yetkinlikYazabilir && (
                <AranabilirSecim etiket={`${k.ad} için ayar yetkinliği ekle`} tur="makine" deger="" yerTutucu="+ Ayar…" disabled={yKapali}
                  secenekler={ayarSecenekleri} sec={(d) => { if (d !== '') ayarEkle(d); }} />
              )}
            </span>
          </div>
        )}
        {duzenlenen && (
          <div className="tc-ist-kisi-satir" role="group" aria-label={`${k.ad} yetkinlik ayrıntısı`}>
            <span className="tc-ist-kisi-etiket">{duzenlenen.baslik}</span>
            <span className="tc-ist-ata-satir">
              {duzenlenen.duzey !== undefined && (
                <label className="tc-alan"><span className="tc-alan-etiket">Düzey</span>
                  <SecimHucresi etiket="Yetkinlik düzeyi" deger={duzenlenen.duzey} bos="Girilmemiş" secenekler={DUZEY_SECENEKLERI} kaydet={(d) => duzenlenenYaz({ ...duzenlenen, duzey: d })} />
                  <small className="tc-ist-ipucu">1 hiç bilmez, 5 çok iyi bilir. 3 ve altı gözetimle çalışır.</small>
                </label>
              )}
              {/* Geçmiş bitiş belgelenmiş eski yetkinliği kayda geçirmek için açıktır; yazan, kaydın hemen süresi dolmuş sayılacağını bilsin (IST-5). */}
              <Girdi etiket="Geçerlilik bitişi" type="date" value={duzenlenen.bitis} onChange={(o) => duzenlenenYaz({ ...duzenlenen, bitis: o.target.value })}
                ipucu={duzenlenen.bitis !== '' && duzenlenen.bitis < tesisGunu(Date.now()) ? 'Tarih geçmişte: kaydedilince yetkinlik hemen "süresi doldu" olur, iş başlatmaz.' : 'Boşsa süresiz.'} />
              <Girdi etiket="Dayanak" value={duzenlenen.dayanak} maxLength={300} onChange={(o) => duzenlenenYaz({ ...duzenlenen, dayanak: o.target.value })} ipucu="Eğitim ya da sertifika." />
              <Dugme simge="check" disabled={yKapali} onClick={ayrintiKaydet}>Kaydet</Dugme>
              <Dugme simge="x" disabled={yKapali} onClick={() => duzenlenenYaz(null)}>Vazgeç</Dugme>
            </span>
          </div>
        )}
        {kisitYazabilir && (
          <div className="tc-ist-kisi-satir">
            <span className="tc-ist-kisi-etiket">Çalışabildiği iş merkezleri</span>
            <span className="tc-ist-cipler" role="group" aria-label={`${k.ad} iş merkezi kısıtı`}>
              {kisit.isError && <small className="tc-ist-ipucu">Alınamadı</small>}
              {v.merkezler.filter((m) => m.aktif || kisitli.includes(m.id)).map((m) => (
                <button key={m.id} type="button" className="tc-ist-secmeli" aria-pressed={kisitli.includes(m.id)} disabled={kendisi || y.mesgul || !kisit.isSuccess}
                  onClick={() => y.gonder({ yol: `/kisi-is-merkezleri/${k.id}/belirle`, govde: { isMerkeziIdleri: kisitli.includes(m.id) ? kisitli.filter((x) => x !== m.id) : [...kisitli, m.id] }, satir })}>
                  <span className="tc-ist-mono">{m.kod}</span> {m.ad}
                </button>
              ))}
              {kisit.isSuccess && kisitli.length === 0 && <small className="tc-ist-ipucu">Hiçbiri seçili değil: her iş merkezinde çalışır</small>}
              {kendisi && <small className="tc-ist-ipucu">Kendi kısıtınızı değiştiremezsiniz</small>}
            </span>
          </div>
        )}
        <SatirHatasi ileti={y.hatalar[satir] ?? (vy.isError ? hataIletisi(vy.error, 'Vardiya kaydedilemedi.') : undefined)} />
      </div>
      {cikarilan && (
        <CikarOnayi tur={cikarilan.tur} hedefId={cikarilan.hedefId} kisi={{ kisiId: k.id, kisiAd: `${k.ad}: ${adi(cikarilan)}` }} mesgul={y.mesgul}
          vazgec={() => cikarilanYaz(null)}
          onayla={(govde) => { y.gonder({ yol: `${ATAMA_YOLU[cikarilan.tur](cikarilan.hedefId)}/${k.id}/cikar`, govde, satir }); cikarilanYaz(null); }} />
      )}
    </article>
  );
}

// Personel: kişiler atandıkları iş merkezine göre gruplu; atama, yetkinlik, iş merkezi kısıtı ve vardiya kartta yazılır.
// Ekipler aynı bölümün altındadır.
export function PersonelSekmesi({ v, y, yazabilir, yetkinlikYazabilir, ekipYazabilir, kisitYazabilir, benId, kisiAcabilir, vardiyaYazabilir }: {
  v: TesisVerisi; y: TesisYaz; yazabilir: boolean; yetkinlikYazabilir: boolean; ekipYazabilir: boolean; kisitYazabilir: boolean; benId: number; kisiAcabilir: boolean; vardiyaYazabilir: boolean;
}) {
  // 3616: İK'dan "Yetkinlik ekle" bağlantısı kişi seçili açar (/istasyonlar/personel?kisi=<id>).
  const [adres] = useSearchParams();
  const adresKisi = Number(adres.get('kisi')) || null;
  const [yazilanAra, yazilanAraYaz] = useAdresAramasi('kisi-ara');
  const [elle, elleYaz] = useState(false);
  const araYaz = (d: string) => { elleYaz(true); yazilanAraYaz(d); };
  const ara = elle || yazilanAra !== '' ? yazilanAra : v.kisiler?.find((x) => x.id === adresKisi)?.ad ?? '';
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // 1951: seçilen kişilere tek komutla vardiya (vardiya modülünün toplu ucu); cevap takvimin tamamıdır.
  const [secili, seciliYaz] = useState<ReadonlySet<number>>(new Set());
  const [topluVardiya, topluVardiyaYaz] = useState('');
  const [reddedilen, reddedilenYaz] = useState<ReadonlySet<number>>(new Set());
  const toplu = useMutation({
    mutationFn: (g: { kisiIdleri: number[]; vardiyaId: number | null }) => api.post<TakvimCevabi>('/kisi-vardiyalari/toplu-belirle', g),
    onMutate: () => reddedilenYaz(new Set()),
    onSuccess: (t, g) => {
      istemci.setQueryData(TAKVIM_ANAHTARI, t);
      seciliYaz(new Set());
      topluVardiyaYaz('');
      bildir('tamam', `${g.kisiIdleri.length.toLocaleString('tr-TR')} kişinin vardiyası kaydedildi.`);
    },
    onError: (h) => reddedilenYaz(new Set(reddedilenKisiler(h))),
  });
  if (v.yukleniyor) return <DurumKutusu durum="yukleniyor" />;
  if (v.hata) return <DurumKutusu durum="hata" yenile={v.yenile} />;
  if (v.istasyonKisileri === null || v.makineKisileri === null || v.ekipUyeleri === null) {
    return <DurumKutusu durum="hata" mesaj="Kişi atamaları alınamadı." yenile={v.yenile} />;
  }

  const atamalar: KisiAtamasi[] = [
    ...(v.istasyonKisileri ?? []).map((a) => ({ tur: 'istasyon' as const, hedefId: a.istasyonId, ...a })),
    ...(v.makineKisileri ?? []).map((a) => ({ tur: 'makine' as const, hedefId: a.makineId, ...a })),
    ...(v.ekipUyeleri ?? []).map((a) => ({ tur: 'ekip' as const, hedefId: a.ekipId, ...a })),
  ];
  const kisiler = kisileriBirlestir(v.kisiler, atamalar).filter((k) => aramayaUyar(ara, [k.ad]));
  const merkezi = (k: KisiOzeti) => kisininMerkezi(k,
    (id) => v.istasyonlar.find((i) => i.id === id)?.isMerkeziId ?? null,
    (id) => v.makineler.find((m) => m.id === id)?.istasyonId ?? null,
    (id) => v.ekipler?.find((e) => e.id === id)?.istasyonId ?? null);
  const gruplar = [
    ...v.merkezler.map((m) => ({ id: m.id as number | null, baslik: `${m.kod} ${m.ad}`, kisiler: kisiler.filter((k) => merkezi(k) === m.id) })),
    { id: null, baslik: 'İş merkezi atanmamış', kisiler: kisiler.filter((k) => merkezi(k) === null) },
  ].filter((g) => g.kisiler.length > 0);
  const aktifVardiyalar = (v.takvim?.vardiyalar ?? []).filter((x) => x.aktif);
  // Sayılar vardiya modülünün tek tanımından gelir (Vardiya sayfası da aynısını gösterir).
  const kadro = v.takvim?.kadro ?? [];
  const kadroSayisi = (m: number, vardiyaId: number) => kadro.find((k) => k.isMerkeziId === m && k.vardiyaId === vardiyaId)?.kisiIdleri.length ?? 0;
  const kadroToplami = (m: number) => new Set(kadro.filter((k) => k.isMerkeziId === m).flatMap((k) => k.kisiIdleri)).size;
  const kadroMerkezleri = v.merkezler.filter((m) => kadroToplami(m.id) > 0);
  // Açık vardiya: iş merkezinin haftalık düzeninde en az bir günü olan aktif vardiya (vardiya modülünün kadro tanımıyla aynı).
  const topluAcik = vardiyaYazabilir && Boolean(v.takvim);
  // Seçim listede kalan kişilerle sınırlıdır; arama yalnız görünenleri değiştirir, seçili kalanlar komuta gider.
  const tumKisiler = kisileriBirlestir(v.kisiler, atamalar);
  const seciliIdler = tumKisiler.filter((k) => secili.has(k.id)).map((k) => k.id);
  const hepsiSecili = kisiler.length > 0 && kisiler.every((k) => secili.has(k.id));
  const seciminiDegistir = (idler: number[], sec: boolean) => seciliYaz((o) => {
    const yeni = new Set(o);
    for (const id of idler) { if (sec) yeni.add(id); else yeni.delete(id); }
    return yeni;
  });
  const topluUygula = () => toplu.mutate({ kisiIdleri: seciliIdler, vardiyaId: topluVardiya === YOK ? null : Number(topluVardiya) });
  const aktifVardiyaIdleri = new Set(aktifVardiyalar.map((x) => x.id));
  const acikVardiyaSayisi = (m: number | null) => (m === null ? 0
    : new Set((v.takvim?.matris ?? []).filter((x) => x.isMerkeziId === m && aktifVardiyaIdleri.has(x.vardiyaId)).map((x) => x.vardiyaId)).size);

  return (
    <div className="tc-ist-bolum">
      <div className="tc-ist-arac">
        <Girdi etiket="Kişi ara" type="search" placeholder="Kişi adı" value={ara} onChange={(o) => araYaz(o.target.value)} />
        {/* Kişi İK'da açılır (1927 a, 1928 a: kayıt ve işe alış İK'nındır); burada yalnız atanır. */}
        {topluAcik && kisiler.length > 0 && (
          <label className="tc-isaret">
            <SecimKutusu etiket="Görünen kişilerin hepsini seç" secili={hepsiSecili} kismen={!hepsiSecili && kisiler.some((k) => secili.has(k.id))}
              degistir={(s) => seciminiDegistir(kisiler.map((k) => k.id), s)} />
            <span>Görünenlerin hepsini seç ({kisiler.length.toLocaleString('tr-TR')})</span>
          </label>
        )}
        {kisiAcabilir && <div className="tc-ist-arac-sag"><Link className="tc-dugme tc-dugme-birincil tc-dugme-normal" to={IK_YENI_KISI}><Simge ad="plus" />Kişi</Link></div>}
      </div>
      <p className="tc-ist-ipucu">
        Kişinin atamalarının toplamı 100'ü geçemez. Yetkinlik kişinin çalışabildiği istasyonlardır; plan yetkin olmadığı istasyondaki işi uyarır.
        Vardiyası seçilmeyen kişi iş merkezinin bütün açık vardiyalarında sayılır.
      </p>
      {topluAcik && (
        <TopluCubuk sayi={seciliIdler.length} temizle={() => { seciliYaz(new Set()); reddedilenYaz(new Set()); toplu.reset(); }}
          ret={toplu.isError ? hataIletisi(toplu.error, 'Vardiya kaydedilemedi.') : null}>
          <select className="tc-alan-kutu tc-ist-hucre" aria-label="Seçilenlerin vardiyası" value={topluVardiya} disabled={toplu.isPending}
            onChange={(o) => topluVardiyaYaz(o.target.value)}>
            <option value="">Vardiya seç…</option>
            {aktifVardiyalar.map((x) => <option key={x.id} value={x.id}>{x.ad} {x.baslangic}-{x.bitis}</option>)}
            <option value={YOK}>Bütün vardiyalar (seçimi kaldır)</option>
          </select>
          <Dugme simge="check" disabled={topluVardiya === '' || toplu.isPending} onClick={topluUygula}>Vardiyayı uygula</Dugme>
        </TopluCubuk>
      )}
      {v.takvim && aktifVardiyalar.length > 0 && kadroMerkezleri.length > 0 && (
        <section className="tc-ist-panel" aria-label="Vardiya başına personel">
          <h3 className="tc-ist-alt-baslik">Vardiya başına personel</h3>
          <div className="tc-ist-matris-kap">
            <table className="tc-ist-matris">
              <thead><tr><th scope="col">İş merkezi</th>{aktifVardiyalar.map((x) => <th key={x.id} scope="col">{x.ad}<br /><small>{x.baslangic}-{x.bitis}</small></th>)}<th scope="col">Toplam</th></tr></thead>
              <tbody>
                {kadroMerkezleri.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">{m.kod} {m.ad}</th>
                    {aktifVardiyalar.map((x) => <td key={x.id}>{kadroSayisi(m.id, x.id)}</td>)}
                    <td><b>{kadroToplami(m.id)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {gruplar.length === 0 && <DurumKutusu durum="bos" mesaj={ara.trim() === '' ? 'Kişi yok.' : 'Aramaya uyan kişi yok.'} />}
      {gruplar.map((g) => (
        <section key={g.id ?? 'yok'} className={`tc-ist-panel ${merkezRengi(g.id)}`} aria-label={g.baslik}>
          <div className="tc-ist-grup-bas"><h3 className="tc-ist-alt-baslik">{g.baslik}</h3><small className="tc-ist-ipucu">{g.kisiler.length} kişi</small></div>
          {g.kisiler.map((k) => (
            <PersonelKarti key={k.id} k={k} v={v} y={y} yazabilir={yazabilir} yetkinlikYazabilir={yetkinlikYazabilir} kisitYazabilir={kisitYazabilir} kendisi={k.id === benId} vardiyaYazabilir={vardiyaYazabilir} renk={merkezRengi(g.id)}
              cokVardiyali={acikVardiyaSayisi(g.id) > 1} reddedildi={reddedilen.has(k.id)}
              secim={topluAcik ? { secili: secili.has(k.id), degistir: (s) => seciminiDegistir([k.id], s) } : null} />
          ))}
        </section>
      ))}
      <section className="tc-ist-panel" aria-label="Ekipler">
        <h3 className="tc-ist-alt-baslik">Ekipler</h3>
        <Ekipler yazabilir={ekipYazabilir} />
      </section>
    </div>
  );
}
