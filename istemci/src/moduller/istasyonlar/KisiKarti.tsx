import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AtamaTuru, KisiIsMerkezleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, Girdi, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AranabilirSecim } from './AranabilirSecim.tsx';
import { DUZEY_SECENEKLERI, duzeyMetni } from './duzey.ts';
import { SatirHatasi, SecimHucresi } from './Hucreler.tsx';
import { CikarOnayi } from './KisiPaneli.tsx';
import { TEZGAH_SINIRI_EN_COK, kisiAnahtari } from './kisiSatirlari.ts';
import { istasyonSecenekleri, yuzdeMetni, type KisiAtamasi, type KisiOzeti } from './tesis.ts';
import { TAKVIM_ANAHTARI, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';

const ATAMA_YOLU: Record<AtamaTuru, (id: number) => string> = {
  istasyon: (id) => `/istasyonlar/${id}/kisiler`,
  makine: (id) => `/makineler/${id}/kisiler`,
  ekip: (id) => `/ekipler/${id}/uyeler`,
};

// yazabilir kişi atamasını, yetkinlikYazabilir yetkinliği düzenler (3165 a: iki ayrı eylem).
// Adı pencerenin başlığındadır; kart onu yinelemez.
export function KisiKarti({ k, v, y, yazabilir, yetkinlikYazabilir, kisitYazabilir, kendisi, vardiyaYazabilir, cokVardiyali }: {
  k: KisiOzeti; v: TesisVerisi; y: TesisYaz; yazabilir: boolean; yetkinlikYazabilir: boolean; kisitYazabilir: boolean; kendisi: boolean; vardiyaYazabilir: boolean;
  cokVardiyali: boolean;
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
  const satir = `${kisiAnahtari(k.id)}:kart`;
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
      <div className="tc-ist-kisi-govde">
        <div className="tc-ist-kisi-bas">
          {!k.aktif && <Rozet ton="pasif">Pasif</Rozet>}
          <GecmisDugmesi kayitlar={[
            { tablo: 'kisi_is_merkezi', anahtar: { kisi_id: k.id } },
            { tablo: 'istasyonlar_kisi_tezgah_siniri', anahtar: { kisi_id: k.id } },
          ]} />
          {/* Seçince kaydolur; pencere kapanırken "kaydedilmedi" diye sorulmaz. */}
          {v.takvim && (
            <label className="tc-ist-kisi-alan" data-yazi-degil="">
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
                {a?.gecerlilikBitis && (a.gecerli ? ` · ${tarihMetni(a.gecerlilikBitis)} bitiş` : <span className="tc-ist-dal-uyari"> süresi doldu ({tarihMetni(a.gecerlilikBitis)})</span>)}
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
              <label className="tc-ist-kisi-alan" data-yazi-degil="">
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
                  {a.gecerlilikBitis && (a.gecerli ? ` · ${tarihMetni(a.gecerlilikBitis)} bitiş` : <span className="tc-ist-dal-uyari"> süresi doldu ({tarihMetni(a.gecerlilikBitis)})</span>)}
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
              {kisit.isSuccess && kisitli.length === 0 && <small className="tc-ist-ipucu">Hiçbiri seçili değil: her iş merkezinde çalışır.</small>}
              {kendisi && <small className="tc-ist-ipucu">Kendi kısıtınızı değiştiremezsiniz.</small>}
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
