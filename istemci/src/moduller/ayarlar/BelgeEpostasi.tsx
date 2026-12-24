import { type ReactNode, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  BELGE_KONU_EN_UZUN, BELGE_METIN_EN_UZUN, BELGE_PAROLA_EN_UZUN, BELGE_PDF_ADLARI, BELGE_TURU_ADLARI, BELGE_TURU_YER_TUTUCULARI, type BelgeTuru,
} from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type {
  BelgeSablonlariCevabi, BelgeSablonu, BelgeSablonuDegistirGovdesi, BelgeSablonuEki, BelgeSablonuEkGovdesi, PostaHesapSatiri, PostaHesaplariCevabi,
} from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useAyrilma, useKaydedilmemis } from './kaydedilmemis.tsx';
import type { AyarListesiEki } from './SistemAyarlari.tsx';
import './eposta.css';

// 4425: satın alma belgelerinin (Teklif Talep Formu, Sipariş Emri) e-postası kişinin kendi hesabıyla gider. Bu sekmede özellik anahtarı,
// kişi hesapları (parola hiçbir zaman görünmez) ve belge şablonları (konu, metin, varsayılan CC, sabit ekler) durur.
export const BELGE_ANAHTARI = {
  hesaplar: ['ayarlar', 'eposta', 'belge', 'hesaplar'] as const,
  sablonlar: ['ayarlar', 'eposta', 'belge', 'sablonlar'] as const,
};

export function Adres({ a }: { a: string }) {
  const i = a.indexOf('@');
  return i < 0 ? <>{a}</> : <>{a.slice(0, i + 1)}<wbr />{a.slice(i + 1)}</>;
}
const zaman = (deger: string) => new Date(deger).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

export function BelgeEpostasi({ ayarlar }: { ayarlar: (ek: AyarListesiEki) => ReactNode }) {
  const istemci = useQueryClient();
  return (
    <div className="tc-belge-eposta">
      {ayarlar({ kaydedilince: () => { void istemci.invalidateQueries({ queryKey: BELGE_ANAHTARI.hesaplar }); } })}
      <PostaHesaplari />
      <Sablonlar />
    </div>
  );
}

// Yönetici kişi adına parola girer ya da hesabı siler; parola hiçbir zaman gösterilmez ve yönetici o hesapla gönderemez. Sistem
// Ayarları > E-posta da aynı listeyi gösterir (4444). Adres İK'daki iş e-postasıdır; burada yazılmaz, İK'ya bağlantı verilir.
export function PostaHesaplari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: BELGE_ANAHTARI.hesaplar, queryFn: () => api.get<PostaHesaplariCevabi>('/bildirimler/eposta/hesaplar') });
  const ikGorur = (useOturum().data?.islemler ?? []).includes('ik.oku');
  const [parolaKisi, parolaKisiYaz] = useState<PostaHesapSatiri | null>(null);
  const [silinecek, silinecekYaz] = useState<PostaHesapSatiri | null>(null);
  const sil = useMutation({
    mutationFn: (h: PostaHesapSatiri) => api.post<PostaHesaplariCevabi>(`/bildirimler/eposta/hesaplar/${String(h.kisiId)}/sil`, {}),
    onSuccess: (c, h) => { istemci.setQueryData(BELGE_ANAHTARI.hesaplar, c); silinecekYaz(null); bildir('tamam', `${h.ad} hesabı silindi.`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Hesap silinemedi.')); },
  });
  const sutunlar: Sutun<PostaHesapSatiri>[] = [
    { anahtar: 'kisi', baslik: 'Kişi', hucre: (h) => <b>{h.ad}</b> },
    { anahtar: 'adres', baslik: 'Adres', kartta: true, hucre: (h) => (h.adres === null ? <IsEpostasiYok ikGorur={ikGorur} /> : <Adres a={h.adres} />), csv: (h) => h.adres ?? '' },
    {
      anahtar: 'durum', baslik: 'Hesap', kartta: true, csv: (h) => (h.kayitli ? 'Kayıtlı' : 'Yok'),
      hucre: (h) => (
        <span className="tc-eposta-hesap">
          {h.kayitli ? <Rozet ton={h.sonHata ? 'hata' : 'tamam'}>{h.sonHata ? 'Hata' : 'Kayıtlı'}</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Yok</Rozet>}
          {h.sonHata && <small>{`Son hata: ${h.sonHata}`}</small>}
        </span>
      ),
    },
    { anahtar: 'son', baslik: 'Son gönderim', kartta: true, hucre: (h) => (h.sonGonderim === null ? '–' : zaman(h.sonGonderim)), csv: (h) => h.sonGonderim ?? '' },
    {
      anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false,
      hucre: (h) => h.adres !== null && (
        <span className="tc-eposta-eylemler">
          <Dugme simge="lock" onClick={() => { parolaKisiYaz(h); }}>{h.kayitli ? 'Parolayı değiştir' : 'Parola gir'}</Dugme>
          {h.kayitli && <Dugme simge="trash" aria-label={`${h.ad} hesabını sil`} onClick={() => { silinecekYaz(h); }} />}
        </span>
      ),
    },
  ];
  return (
    <Kart baslik="Hesaplar">
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Hesaplar okunamadı.')} yenile={() => { void liste.refetch(); }} />}
      {liste.data && (
        <>
          {!liste.data.ozellik.acik && <p className="tc-ayar-aciklama">{liste.data.ozellik.neden}</p>}
          <Tablo etiket="E-posta hesapları" sutunlar={sutunlar} satirlar={liste.data.hesaplar} satirAnahtari={(h) => String(h.kisiId)} bosMesaj="Satın almada yazan kişi yok." />
        </>
      )}
      {parolaKisi && <ParolaPenceresi kisi={parolaKisi} kapat={() => { parolaKisiYaz(null); }} />}
      {silinecek && (
        <OnayPenceresi acik baslik="E-posta hesabı silinsin mi?" tehlikeli onayMetni="Sil" yukleniyor={sil.isPending}
          onayla={() => { sil.mutate(silinecek); }} vazgec={() => { silinecekYaz(null); }}>
          <p>{`${silinecek.ad} kişisinin kayıtlı parolası silinir; kişi belge e-postası göndermek için parolayı yeniden girer.`}</p>
        </OnayPenceresi>
      )}
    </Kart>
  );
}

function IsEpostasiYok({ ikGorur }: { ikGorur: boolean }) {
  return (
    <span className="tc-eposta-adres-yok">
      İK&apos;da iş e-postası yok
      {ikGorur && <Link to="/ik/personel">İK kartında adres gir</Link>}
    </span>
  );
}

function ParolaPenceresi({ kisi, kapat }: { kisi: PostaHesapSatiri; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [parola, parolaYaz] = useState('');
  const kaydet = useMutation({
    mutationFn: () => api.post<PostaHesaplariCevabi>(`/bildirimler/eposta/hesaplar/${String(kisi.kisiId)}/parola`, { parola }),
    onSuccess: (c) => { istemci.setQueryData(BELGE_ANAHTARI.hesaplar, c); bildir('tamam', `${kisi.ad} için parola şifreli kaydedildi.`); kapat(); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Parola kaydedilemedi.')); },
  });
  const formKimligi = `belge-parola-${String(kisi.kisiId)}`;
  return (
    <Pencere acik kapat={kapat} baslik={`${kisi.ad}: e-posta parolası`} alt={(
      <>
        <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="lock" type="submit" form={formKimligi} disabled={parola === ''} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
      </>
    )}>
      <form id={formKimligi} onSubmit={(e) => { e.preventDefault(); if (parola !== '') kaydet.mutate(); }}>
        <Girdi etiket="E-posta parolası" type="password" autoComplete="new-password" value={parola} maxLength={BELGE_PAROLA_EN_UZUN}
          onChange={(e) => { parolaYaz(e.target.value); }}
          ipucu={kisi.adres === null ? undefined : `Kullanıcı adı ${kisi.adres}. Şifreli saklanır, bir daha gösterilmez; siz de göremezsiniz.`} />
      </form>
    </Pencere>
  );
}

// Belge türü solda seçilir, formu sağda (ön izlemedeki düzen); sabit ekler yüklenir yüklenmez kaydolur, konu, metin ve CC Kaydet'le.
function Sablonlar() {
  const liste = useQuery({ queryKey: BELGE_ANAHTARI.sablonlar, queryFn: () => api.get<BelgeSablonlariCevabi>('/bildirimler/eposta/belge-sablonlari') });
  const [tur, turYaz] = useState<BelgeTuru>('teklif-talebi');
  const ayril = useAyrilma();
  const secili = liste.data?.sablonlar.find((s) => s.tur === tur);
  return (
    <Kart baslik="Belge şablonları">
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Şablonlar okunamadı.')} yenile={() => { void liste.refetch(); }} />}
      {liste.data && (
        <div className="tc-eposta-sablonlar">
          <ul className="tc-eposta-sablon-listesi" aria-label="Belge türleri">
            {liste.data.sablonlar.map((s) => (
              <li key={s.tur}>
                <Dugme tur={s.tur === tur ? 'birincil' : 'ikincil'} aria-pressed={s.tur === tur} onClick={() => { ayril(() => { turYaz(s.tur); }); }}>{BELGE_TURU_ADLARI[s.tur]}</Dugme>
              </li>
            ))}
          </ul>
          {secili && <SablonFormu key={`${secili.tur}:${String(secili.surum ?? 0)}`} sablon={secili} alanAdlari={liste.data.alanAdlari} />}
        </div>
      )}
    </Kart>
  );
}

const ccMetni = (cc: readonly string[]) => cc.join(', ');
const ccListesi = (metin: string) => metin.split(/[,;\s]+/).map((a) => a.trim()).filter((a) => a !== '');

function SablonFormu({ sablon, alanAdlari }: { sablon: BelgeSablonu; alanAdlari: readonly string[] }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [konu, konuYaz] = useState(sablon.konu);
  const [metin, metinYaz] = useState(sablon.metin);
  const [cc, ccYaz] = useState(ccMetni(sablon.cc));
  const [oran, oranYaz] = useState<number | null>(null);
  const [silinecek, silinecekYaz] = useState<BelgeSablonuEki | null>(null);
  const yol = `/bildirimler/eposta/belge-sablonlari/${sablon.tur}`;
  const ad = BELGE_TURU_ADLARI[sablon.tur];
  useKaydedilmemis(`${ad} şablonu`, konu !== sablon.konu || metin !== sablon.metin || ccMetni(ccListesi(cc)) !== ccMetni(sablon.cc));
  const yaz = (c: BelgeSablonlariCevabi) => { istemci.setQueryData(BELGE_ANAHTARI.sablonlar, c); };
  const kaydet = useMutation({
    mutationFn: () => api.post<BelgeSablonlariCevabi>(`${yol}/degistir`, { konu, metin, cc: ccListesi(cc), surum: sablon.surum } satisfies BelgeSablonuDegistirGovdesi),
    onSuccess: (c) => { yaz(c); bildir('tamam', `${ad} şablonu kaydedildi.`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Şablon kaydedilemedi.')); },
  });
  const ekle = useMutation({
    mutationFn: (g: BelgeSablonuEkGovdesi) => api.post<BelgeSablonlariCevabi>(`${yol}/ekler/ekle`, g),
    onSuccess: (c, g) => { yaz(c); bildir('tamam', `${g.ad} sabit eklere eklendi.`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Dosya eklenemedi.')); },
  });
  const sil = useMutation({
    mutationFn: (e: BelgeSablonuEki) => api.post<BelgeSablonlariCevabi>(`${yol}/ekler/${e.ozet}/sil`, {}),
    onSuccess: (c, e) => { yaz(c); silinecekYaz(null); bildir('tamam', `${e.ad} sabit eklerden çıkarıldı.`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Dosya çıkarılamadı.')); },
  });
  const yukle = async (d: File | null): Promise<void> => {
    if (d === null) return;
    oranYaz(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await d.arrayBuffer()), oranYaz);
      ekle.mutate({ ozet, ad: d.name });
    } catch (e) {
      bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Yükleme kesildi; yeniden seçin.'));
    } finally {
      oranYaz(null);
    }
  };
  const mesgul = oran !== null || ekle.isPending || sil.isPending;
  const formKimligi = `belge-sablonu-${sablon.tur}`;
  return (
    <div className="tc-belge-sablon" aria-label={`${ad} şablonu`} role="group">
      <form id={formKimligi} className="tc-belge-sablon-form" onSubmit={(e) => { e.preventDefault(); kaydet.mutate(); }}>
        <Girdi etiket="Konu" value={konu} maxLength={BELGE_KONU_EN_UZUN} onChange={(e) => { konuYaz(e.target.value); }} />
        <CokSatir etiket="Metin" rows={8} value={metin} maxLength={BELGE_METIN_EN_UZUN} onChange={(e) => { metinYaz(e.target.value); }}
          ipucu={`Kullanılabilen alanlar: ${BELGE_TURU_YER_TUTUCULARI[sablon.tur].join(', ')}`} />
        <Girdi etiket="Varsayılan CC" value={cc} onChange={(e) => { ccYaz(e.target.value); }}
          ipucu={alanAdlari.length === 0 ? 'Şirket alan adı tanımlı değil; varsayılan CC boş kalır.' : `Yalnız şirket adresleri (${alanAdlari.join(', ')}); virgülle ayırın.`} />
      </form>
      <fieldset className="tc-belge-ekler" disabled={mesgul}>
        <legend>Sabit ekler</legend>
        <IsaretKutusu etiket={`${BELGE_PDF_ADLARI[sablon.tur]} PDF'i (her gönderimde, kaydın son hâlinden)`} checked disabled readOnly />
        {sablon.ekler.map((e) => (
          <div key={e.ozet} className="tc-belge-ek">
            <span>{`${e.ad} (${boyutMetni(e.boyut)})`}</span>
            <Dugme simge="trash" aria-label={`${e.ad} çıkar`} onClick={() => { silinecekYaz(e); }} />
          </div>
        ))}
        <Girdi etiket="Dosya ekle" type="file" accept={SABLON_EK_KABUL}
          onChange={(e) => { const d = e.target.files?.[0] ?? null; e.target.value = ''; void yukle(d); }}
          ipucu="PDF, resim ya da Office dosyası; en çok 5 dosya, toplam 10 MB." />
        {oran !== null && <span className="tc-belge-yukleme"><progress max={1} value={oran} aria-label="Yükleniyor" />{`Yükleniyor %${String(Math.round(oran * 100))}`}</span>}
      </fieldset>
      <div className="tc-eposta-eylemler">
        <Dugme tur="birincil" simge="check" type="submit" form={formKimligi} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
      </div>
      {silinecek && (
        <OnayPenceresi acik baslik="Sabit ek çıkarılsın mı?" tehlikeli onayMetni="Çıkar" yukleniyor={sil.isPending}
          onayla={() => { sil.mutate(silinecek); }} vazgec={() => { silinecekYaz(null); }}>
          <p>{`${silinecek.ad} bundan sonraki ${ad.toLocaleLowerCase('tr-TR')} e-postalarına eklenmez.`}</p>
        </OnayPenceresi>
      )}
    </div>
  );
}

const SABLON_EK_KABUL = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,application/pdf,image/png,image/jpeg';
const boyutMetni = (b: number) => (b < 1024 * 1024 ? `${String(Math.max(1, Math.round(b / 1024)))} KB` : `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`);
