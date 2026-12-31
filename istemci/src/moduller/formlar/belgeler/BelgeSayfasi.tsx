import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SISTEM_FORMLARI, bosFormYolu } from '#paylasilan/sistem-formlari.ts';
import type { YonetimBelgesiAyrintisi, YonetimSurumu } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TUR_ADLARI, YONETIM_DOSYA_TUR_ADLARI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { Bant, BilgiListesi, CokSatir, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, SayfaBasligi, useBildirim, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../../ortak/veri/api.ts';
import { ikiliOku } from '../../../ortak/veri/dosya-aktarimi.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { tarihMetni, zamanMetni } from '../gorunum.ts';
import { useBelge, useTelefonProfili } from '../veri.ts';
import { BilgiPenceresi, KomutPenceresi, SurumPenceresi, belgeYolu, komutHatasi, useBelgeKomutu } from './BelgePencereleri.tsx';
import { DosyaCipleri, surumDosyaYolu, type InenDosya } from './DosyaCipleri.tsx';
import { KimGorurSatiri } from './KimGorur.tsx';
import { SURUM_DURUMU, belgeDurumu, surumAdi } from './gorunum.ts';
import { BosFormBagi } from '../BosFormBagi.tsx';
import '../formlar.css';

type Islem = 'bilgi' | 'surum' | 'gonder' | 'yururluk' | 'yayimla' | 'geri-cevir' | 'kaldir' | 'taslak-sil';

export function BelgeSayfasi() {
  const { id } = useParams();
  const q = useBelge(Number(id));
  // Kısıtlanan ya da kaldırılan belge önbellekten gösterilmez: son okuma "bulunamadı" ise ekran da onu yazar.
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Belge alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Belge yükleniyor" />;
  return <Belge key={q.data.belge.id} veri={q.data} />;
}

function Belge({ veri }: { veri: YonetimBelgesiAyrintisi }) {
  const git = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kisiYetkisi = useYetki();
  const { belge: b, surumler } = veri;
  const salt = useTelefonProfili();
  const yetki = salt ? { hazirlar: false, yayimlar: false } : veri.yetki;
  const [islem, islemYaz] = useState<Islem | null>(null);
  const [secilen, secilenYaz] = useState<number | null>(null);
  const acik = surumler.find((s) => s.id === b.acik?.surumId) ?? null;
  const kaldirildi = b.durum === 'kaldirildi';
  const son = surumler.find((s) => s.durum === 'yayinda') ?? null;
  const yururlukte = kaldirildi ? null : son;
  const onayda = acik?.durum === 'onay-bekliyor';
  // Yayımlayacak kişi önce onay bekleyeni, öbürleri yürürlükteki sürümü görür; geçersiz sürüm yalnız seçilince açılır.
  const gorunen = surumler.find((s) => s.id === secilen) ?? (yetki.yayimlar && onayda ? acik : son ?? acik ?? surumler[0] ?? null);
  const yol = salt ? null : veri.yururlugeAlir;
  const kaldirir = salt ? null : veri.kaldirir;
  const govde = acik === null ? null : { surumId: acik.id, surum: b.surum };
  const geriCek = useBelgeKomutu(() => api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/geri-cek`, govde), () => { bildir('tamam', 'Taslak geri çekildi.'); });
  const kapat = () => islemYaz(null);
  const eylemler: MenuOgesi[] = [
    ...(yetki.yayimlar && onayda ? [{ anahtar: 'geri-cevir', baslik: 'Geri çevir', simge: 'back' as const, sec: () => islemYaz('geri-cevir') }] : []),
    ...(yetki.hazirlar && onayda ? [{ anahtar: 'geri-cek', baslik: 'Geri çek', simge: 'rotate' as const, sec: () => geriCek.mutate(undefined) }] : []),
    ...(yetki.hazirlar && !onayda && acik !== null ? [
      { anahtar: 'taslak', baslik: 'Taslağı düzenle', simge: 'edit' as const, sec: () => islemYaz('surum') },
      { anahtar: 'taslak-sil', baslik: 'Taslağı sil', simge: 'trash' as const, sec: () => islemYaz('taslak-sil') },
    ] : []),
    ...(yetki.hazirlar && !onayda && !kaldirildi ? [{ anahtar: 'bilgi', baslik: 'Bilgileri düzenle', simge: 'edit' as const, sec: () => islemYaz('bilgi') }] : []),
    ...(yol === 'kagittan' && b.acik?.eksik == null ? [{ anahtar: 'kagittan', baslik: 'Kâğıttan yürürlüğe al', simge: 'file' as const, sec: () => islemYaz('yururluk') }] : []),
    ...(kaldirir !== null ? [{ anahtar: 'kaldir', baslik: 'Yürürlükten kaldır', simge: 'x' as const, sec: () => islemYaz('kaldir') }] : []),
  ];
  const birincil = yetki.yayimlar && onayda ? { etiket: 'Yayımla', simge: 'check' as const, yap: () => islemYaz('yayimla') }
    : yol === 'form' ? { etiket: 'Yürürlüğe al', simge: 'check' as const, yap: () => islemYaz('yururluk'), pasif: b.acik?.eksik != null }
    : yetki.hazirlar && acik?.durum === 'taslak' ? { etiket: 'Onaya gönder', simge: 'check' as const, yap: () => islemYaz('gonder'), pasif: b.acik?.eksik != null }
      : yetki.hazirlar && yururlukte !== null && acik === null ? { etiket: 'Yeni sürüm', simge: 'plus' as const, yap: () => islemYaz('surum') } : null;
  const durum = belgeDurumu(b);
  const sistem = SISTEM_FORMLARI.find((f) => f.anahtar === b.sistemFormu) ?? null;
  const bosForm = sistem === null || salt || !kisiYetkisi.var('kalite-merkezi.oku') ? null : bosFormYolu(sistem);
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik={b.ad} simge="book" geri={{ etiket: 'Formlar Merkezi', yap: () => { void git('/formlar'); } }} alt={`${b.numara} · ${YONETIM_BELGESI_TUR_ADLARI[b.tur]} · ${b.bolum}`}
        eylemler={eylemler} {...(birincil === null ? {} : { birincil })} />
      {geriCek.isError && <p className="tc-frm-hata" role="alert">{komutHatasi(geriCek.error, 'İşlem yapılamadı.')}</p>}
      {veri.kaldirma !== null && <Bant ton="hata" rol="note" baslik="Yürürlükten kaldırıldı">{`${veri.kaldirma.neden} (${veri.kaldirma.kaldiran ?? '—'}, ${zamanMetni(veri.kaldirma.zaman)})`}</Bant>}
      {acik?.geriNeden != null && <Bant ton="uyari" rol="note" baslik={`${surumAdi(acik)} geri çevrildi`}>{`${acik.geriNeden} (${acik.geriCeviren ?? '—'})`}</Bant>}
      {acik?.durum === 'taslak' && b.acik?.eksik != null && <Bant ton="uyari" rol="note">{`${yol === 'form' ? 'Yürürlüğe alınamaz' : 'Onaya gönderilemez'}: ${b.acik.eksik}`}</Bant>}
      {!veri.yayimlayanVar && acik !== null && yol !== 'form' && <Bant ton="uyari" rol="note">Yayımlayabilecek etkin kişi yok. Genel Müdür Yardımcısı rolü verilene kadar belge yayımlanamaz.</Bant>}
      {b.gozdenGecirmeGecti && veri.yetki.hazirlar && <Bant ton="uyari" rol="note">{`Gözden geçirme günü geçti: ${tarihMetni(b.gozdenGecirme)}`}</Bant>}
      <div className="tc-frm-belge">
        <div className="tc-frm-yigin">
          <Kart>
            <BilgiListesi satirlar={[
              // Başlık dar ekranda kısalır; tam ad burada okunur.
              ['Ad', b.ad],
              ['Durum', <Rozet key="d" ton={durum.ton}>{durum.ad}</Rozet>],
              ['Yürürlükteki sürüm', yururlukte === null ? null : `${surumAdi(yururlukte)} · ${tarihMetni(yururlukte.revTarihi)}`],
              ...(b.kagittan ? [['Kaynak', 'Kâğıttan alındı, onaydan geçmedi'] as const] : []),
              ...(sistem === null ? [] : [['Doldurulduğu yer', <Link key="s" to={sistem.yol}>{sistem.yer}</Link>] as const]),
              ...(bosForm === null ? [] : [['Sistemdeki hâli', <BosFormBagi key="bf" adres={bosForm} />] as const]),
              ['Gözden geçirme', b.gozdenGecirme === null ? null : tarihMetni(b.gozdenGecirme)],
              ...(veri.gizlilik === null ? [] : [['Gizlilik', veri.gizlilik] as const]),
              ...(b.kisitli ? [['Kim görür', 'Yalnız seçilen roller'] as const] : []),
            ]} />
          </Kart>
          <Kart baslik="Sürümler">
            <ul className="tc-frm-liste">
              {surumler.map((s) => {
                const satir = (
                  <>
                    <span className="tc-frm-liste-no">{surumAdi(s)}</span>
                    <span className="tc-frm-soluk">{tarihMetni(s.revTarihi)}</span>
                    <Rozet ton={SURUM_DURUMU[s.durum].ton}>{kaldirildi && s.durum === 'yayinda' ? 'Kaldırıldı' : SURUM_DURUMU[s.durum].ad}</Rozet>
                    <span className="tc-frm-belge-not">{surumNotu(s)}</span>
                  </>
                );
                // Telefonda dosya açılmadığı için sürüm seçilmez, yalnız okunur.
                return (
                  <li key={s.id}>
                    {salt ? <div className="tc-frm-liste-bag">{satir}</div>
                      : <button type="button" className="tc-frm-liste-bag tc-frm-liste-dugme" aria-pressed={s.id === gorunen?.id} onClick={() => secilenYaz(s.id)}>{satir}</button>}
                  </li>
                );
              })}
            </ul>
          </Kart>
        </div>
        {gorunen !== null && (salt
          ? <Kart baslik="Belgenin kendisi"><DurumKutusu durum="bos" mesaj="Dosya telefonda açılmaz; bilgisayardan açın." /></Kart>
          : <SurumGoruntusu key={gorunen.id} belge={veri} s={gorunen} />)}
      </div>
      {islem === 'bilgi' && <BilgiPenceresi veri={veri} kapat={kapat} />}
      {islem === 'surum' && <SurumPenceresi veri={veri} kapat={kapat} />}
      {islem === 'gonder' && acik !== null && <Gonder veri={veri} s={acik} kapat={kapat} />}
      {islem === 'yururluk' && acik !== null && <YururlugeAl veri={veri} s={acik} kagittan={yol === 'kagittan'} kapat={kapat} />}
      {islem === 'yayimla' && acik !== null && <Yayimla veri={veri} s={acik} kapat={kapat} />}
      {islem === 'geri-cevir' && govde !== null && <Nedenli baslik="Belgeyi geri çevir" dugme="Geri çevir" etiket="Ne düzeltilecek" yol={`${belgeYolu(b.id)}/geri-cevir`} govde={govde} kapat={kapat} />}
      {islem === 'kaldir' && <Nedenli baslik="Yürürlükten kaldır" dugme="Yürürlükten kaldır" etiket="Neden" yol={`${belgeYolu(b.id)}/${kaldirir === 'form' ? 'form-kaldir' : 'kaldir'}`} govde={{ surum: b.surum }} kapat={kapat}
        aciklama="Belge silinmez, 'Yürürlükten kaldırıldı' yazısıyla okunur. Geri alınmaz; numarası yeniden kullanılmaz." />}
      {islem === 'taslak-sil' && govde !== null && <TaslakSil veri={veri} govde={govde} kapat={kapat} silindi={(belgeSilindi) => {
        kapat();
        if (!belgeSilindi) { void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler }); return; }
        void git('/formlar');
        void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler, exact: true });
      }} />}
    </div>
  );
}

const surumNotu = (s: YonetimSurumu): string => [
  s.neDegisti,
  s.yayimlandi !== null ? `${s.kagittan ? 'Kâğıttan alan' : 'Yayımlayan'} ${s.yayimlayan ?? '—'}${s.adina === null ? '' : ` (${s.adina} adına)`}, ${zamanMetni(s.yayimlandi)}` : `Hazırlayan ${s.hazirlayan ?? '—'}, ${zamanMetni(s.hazirlandi)}`,
].filter((m) => m !== null).join(' · ');

const PDF = 'application/pdf';
function SurumGoruntusu({ belge: { belge: b, surumler }, s }: { belge: YonetimBelgesiAyrintisi; s: YonetimSurumu }) {
  const gecerli = surumler.find((x) => x.durum === 'yayinda');
  const gecersiz = s.durum === 'eski' || b.durum === 'kaldirildi';
  const onay = s.durum === 'taslak' || s.durum === 'onay-bekliyor';
  const onEk = gecersiz ? 'GEÇERSİZ ' : onay ? 'TASLAK ' : '';
  const dosyalar: InenDosya[] = [...(s.dosya === null ? [] : [{ tur: s.dosya.tur, ad: `${onEk}${s.dosya.ad}`, es: false }]), ...(s.es === null ? [] : [{ tur: s.es.tur, ad: `${onEk}${s.es.ad}`, es: true }])];
  return (
    <Kart baslik={`${surumAdi(s)} · ${tarihMetni(s.revTarihi)}`}>
      <div className="tc-frm-yigin">
        {s.durum === 'eski' && <Bant ton="hata" rol="note" baslik="GEÇERSİZ">{gecerli === undefined || b.durum === 'kaldirildi' ? 'Bu sürüm yürürlükte değil.' : `Yürürlükteki sürüm ${surumAdi(gecerli)}.`}</Bant>}
        {onay && <Bant ton="uyari" rol="note">Bu sürüm henüz yayımlanmadı; yürürlükte değil.</Bant>}
        {s.dosya === null ? <DurumKutusu durum="bos" mesaj="Dosyası henüz eklenmedi." />
          : s.dosya.tur === 'pdf' ? <PdfGoruntusu key={s.dosya.ozet} yol={surumDosyaYolu(b.id, s.id, false)} baslik={`${b.numara} ${surumAdi(s)}`} />
            : <DurumKutusu durum="bos" mesaj={`${YONETIM_DOSYA_TUR_ADLARI[s.dosya.tur]} dosyası burada açılmaz; indirip açın.`} />}
        {dosyalar.length > 0 && <DosyaCipleri belgeId={b.id} surumId={s.id} dosyalar={dosyalar} dugme />}
      </div>
    </Kart>
  );
}

// Taslağın dosyası aynı sürümde değişebilir: çağıran özeti anahtar verir, değişince yeniden okunur.
function PdfGoruntusu({ yol, baslik }: { yol: string; baslik: string }) {
  const [adres, adresYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  useEffect(() => {
    const iptal = new AbortController();
    let a: string | null = null;
    ikiliOku(yol, iptal.signal).then((veri) => {
      if (iptal.signal.aborted) return;
      a = URL.createObjectURL(new Blob([new Uint8Array(veri)], { type: PDF }));
      adresYaz(a);
    }, (h: unknown) => { if (!iptal.signal.aborted) hataYaz(h instanceof ApiHatasi && h.durum === 404 ? 'Dosya bulunamadı.' : hataIletisi(h, 'Dosya açılamadı')); });
    return () => { iptal.abort(); if (a !== null) URL.revokeObjectURL(a); };
  }, [yol]);
  if (hata !== null) return <DurumKutusu durum="hata" mesaj={hata} />;
  return adres === null ? <DurumKutusu durum="yukleniyor" mesaj="Dosya açılıyor" /> : <iframe className="tc-frm-pdf" title={baslik} src={adres} />;
}

function YururlugeAl({ veri, s, kagittan, kapat }: { veri: YonetimBelgesiAyrintisi; s: YonetimSurumu; kagittan: boolean; kapat: () => void }) {
  const { bildir } = useBildirim();
  const b = veri.belge;
  const k = useBelgeKomutu(() => api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/yururluge-al`, { surumId: s.id, surum: b.surum, kagittan }), () => {
    bildir('tamam', `${b.numara} ${surumAdi(s)} yürürlükte.`);
    kapat();
  });
  const eskiTarihli = b.revTarihi !== null && s.revTarihi !== null && s.revTarihi < b.revTarihi;
  return (
    <KomutPenceresi baslik={kagittan ? 'Kâğıttan yürürlüğe al' : 'Yürürlüğe alınsın mı?'} dugme="Yürürlüğe al" hazir bekliyor={k.isPending} hata={k.isError ? komutHatasi(k.error, 'Yürürlüğe alınamadı.') : null} gonder={() => k.mutate(undefined)} kapat={kapat}>
      <p>{`${b.numara} ${b.ad}, ${surumAdi(s)} (${tarihMetni(s.revTarihi)}) yürürlüğe girer.${b.revNo === null ? '' : ` Rev ${b.revNo} geçersiz olur.`}`}</p>
      {eskiTarihli && <Bant ton="uyari" rol="note">{`Yürürlükteki Rev ${b.revNo ?? ''} daha yeni tarihli (${tarihMetni(b.revTarihi)}). Doğru revizyon olduğuna bakın.`}</Bant>}
      {kagittan && <p>Belgenin kâğıtta zaten yürürlükte olduğunu beyan edersiniz. Onaya gitmez, "Kâğıttan alındı" diye işaretlenir ve Genel Müdür Yardımcısı'na bildirilir. Sonraki sürümler onaydan geçer.</p>}
      <KimGorurSatiri veri={veri} />
    </KomutPenceresi>
  );
}

function Gonder({ veri, s, kapat }: { veri: YonetimBelgesiAyrintisi; s: YonetimSurumu; kapat: () => void }) {
  const { bildir } = useBildirim();
  const b = veri.belge;
  const k = useBelgeKomutu(() => api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/onaya-gonder`, { surumId: s.id, surum: b.surum }), () => {
    bildir('tamam', 'Onaya gönderildi.');
    kapat();
  });
  return (
    <KomutPenceresi baslik="Onaya gönderilsin mi?" dugme="Onaya gönder" hazir bekliyor={k.isPending} hata={k.isError ? komutHatasi(k.error, 'Gönderilemedi.') : null} gonder={() => k.mutate(undefined)} kapat={kapat}>
      <p>{`${b.numara} ${b.ad}, ${surumAdi(s)} (${tarihMetni(s.revTarihi)}) onay listesine düşer; yayımlanana ya da geri çekilene kadar değiştirilemez.`}</p>
      <KimGorurSatiri veri={veri} />
    </KomutPenceresi>
  );
}

function Yayimla({ veri, s, kapat }: { veri: YonetimBelgesiAyrintisi; s: YonetimSurumu; kapat: () => void }) {
  const { bildir } = useBildirim();
  const b = veri.belge;
  const [tarih, tarihYaz] = useState('');
  const k = useBelgeKomutu(() => api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/yayimla`, { surumId: s.id, gozdenGecirme: tarih === '' ? null : tarih, surum: b.surum }), () => {
    bildir('tamam', `${b.numara} ${surumAdi(s)} yayımlandı.`);
    kapat();
  });
  return (
    <KomutPenceresi baslik="Yayımlansın mı?" dugme="Yayımla" hazir bekliyor={k.isPending} hata={k.isError ? komutHatasi(k.error, 'Yayımlanamadı.') : null} gonder={() => k.mutate(undefined)} kapat={kapat}>
      <p>{`${b.numara} ${b.ad}, ${surumAdi(s)} (${tarihMetni(s.revTarihi)}) yürürlüğe girer.${b.revNo === null ? '' : ` Rev ${b.revNo} geçersiz olur.`}`}</p>
      <KimGorurSatiri veri={veri} />
      {s.neDegisti !== null && <p><strong>Ne değişti: </strong>{s.neDegisti}</p>}
      <Girdi etiket="Sonraki gözden geçirme" type="date" value={tarih} onChange={(e) => tarihYaz(e.target.value)} ipucu="Boş bırakılabilir." />
    </KomutPenceresi>
  );
}

function Nedenli({ baslik, dugme, etiket, yol, govde, aciklama, kapat }: { baslik: string; dugme: string; etiket: string; yol: string; govde: object; aciklama?: string; kapat: () => void }) {
  const [neden, nedenYaz] = useState('');
  const k = useBelgeKomutu(() => api.post<YonetimBelgesiAyrintisi>(yol, { ...govde, neden }), kapat);
  return (
    <KomutPenceresi baslik={baslik} dugme={dugme} hazir={neden.trim() !== ''} bekliyor={k.isPending} hata={k.isError ? komutHatasi(k.error, 'İşlem yapılamadı.') : null} gonder={() => k.mutate(undefined)} kapat={kapat}>
      {aciklama !== undefined && <p>{aciklama}</p>}
      <CokSatir etiket={etiket} required rows={3} maxLength={500} value={neden} onChange={(e) => nedenYaz(e.target.value)} />
    </KomutPenceresi>
  );
}

function TaslakSil({ veri, govde, silindi, kapat }: { veri: YonetimBelgesiAyrintisi; govde: object; silindi: (belge: boolean) => void; kapat: () => void }) {
  const [hata, hataYaz] = useState<string | null>(null);
  const [bekliyor, bekliyorYaz] = useState(false);
  const sil = async () => {
    bekliyorYaz(true);
    try { silindi((await api.post<{ belgeSilindi: boolean }>(`${belgeYolu(veri.belge.id)}/taslak-sil`, govde)).belgeSilindi); } catch (h) { hataYaz(hataIletisi(h, 'Silinemedi.')); bekliyorYaz(false); }
  };
  return (
    <OnayPenceresi acik baslik="Taslak silinsin mi?" onayMetni="Taslağı sil" tehlikeli yukleniyor={bekliyor} onayla={() => { void sil(); }} vazgec={kapat}>
      {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
      <p>{veri.belge.durum === 'taslak' ? 'Belge hiç yayımlanmadı; taslakla birlikte belge de silinir.' : 'Yürürlükteki sürüm kalır, yalnız taslak silinir.'}</p>
      {veri.belge.durum === 'taslak' && veri.belge.acik?.geriCevrildi === true && <p>Belge geri çevrilmişti: aynı kodla yeniden yüklenen prosedür ya da talimat yine onaya gider.</p>}
    </OnayPenceresi>
  );
}
