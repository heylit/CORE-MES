import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import type {
  HesapAcCevabi, HesapGovdesi, KisiDuzenleGovdesi, KisiOzeti, KisiZimmetleriCevabi, PersonelCevabi, ParolaGovdesi, PinVerCevabi, PinVerGovdesi, RollerCevabi,
} from '#paylasilan/sozlesme/kisiler.ts';
import type { KendiParolaGovdesi } from '#paylasilan/sozlesme/oturum.ts';
import { Bant, BilgiListesi, Dugme, DurumKutusu, Girdi, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisKaydi } from '../../ortak/veri/acilis-kaydi.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { DEMIRBAS_TURU } from '../idari-isler/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kullaniciAdiOner } from './kullanici-adi.ts';
import { ayniAdliKisiler } from './suzme.ts';

// Yazma cevabındaki kişi listede yerine konur (yoksa eklenir): ikinci bir okuma beklenmez.
export function listeyeYaz(istemci: ReturnType<typeof useQueryClient>, guncel: KisiOzeti): void {
  istemci.setQueryData<PersonelCevabi>(anahtarlar.kisiler, (onceki) => {
    if (!onceki) return onceki;
    const mevcut = onceki.kisiler.some((k) => k.id === guncel.id);
    return { kisiler: mevcut ? onceki.kisiler.map((k) => (k.id === guncel.id ? guncel : k)) : [...onceki.kisiler, guncel] };
  });
}

const eskiSurumHatasiMi = (hata: unknown): boolean => hata instanceof ApiHatasi && eskiSurumMu(hata.govde);
// Kayıt başkası tarafından değiştirilmişse (409, eski sürüm) liste yenilenir: kullanıcı güncel kaydı görüp yeniden dener.
export function eskiyseYenile(istemci: ReturnType<typeof useQueryClient>, hata: unknown): void {
  if (eskiSurumHatasiMi(hata)) void istemci.invalidateQueries({ queryKey: anahtarlar.kisiler });
}

// Pasife alma engellenmez: eşya sonradan da geri alınır. Okunamayan zimmet "yok" sayılmaz.
export function PasifZimmetleri({ kisi }: { kisi: KisiOzeti }) {
  const zimmetGorur = useOturum().data?.islemler.includes('idari-isler.oku') === true;
  const veri = useQuery({ queryKey: anahtarlar.zimmetler(kisi.id), queryFn: () => api.get<KisiZimmetleriCevabi>(`/kisiler/${kisi.id}/zimmetler`), staleTime: 0 });
  if (veri.isPending) return <p role="status">Üzerindeki zimmetlere bakılıyor…</p>;
  const zimmetler = veri.isError ? null : veri.data.zimmetler;
  if (zimmetler === null) return <Bant ton="uyari">Üzerindeki zimmetler okunamadı; geri alınacak demirbaş olabilir.</Bant>;
  if (zimmetler.length === 0) return <p>Bu kişiye bağlı açık zimmet yok. Kişisi seçilmemiş eski zimmetler Demirbaş ve zimmet ekranında durur.</p>;
  return (
    <div className="tc-personel-zimmet-kutu"><Bant ton="uyari" baslik={`Üzerinde ${String(zimmetler.length)} demirbaş var`}>
      <ul className="tc-personel-zimmet">
        {zimmetler.map((z) => <li key={z.demirbasNo}><span className="mono">{z.demirbasNo}</span> · {[DEMIRBAS_TURU[z.tur].etiket, z.markaModel].filter(Boolean).join(', ')}</li>)}
      </ul>
      {zimmetGorur ? <Link className="tc-personel-baglanti" to={`/idari-isler/zimmet?ara=${encodeURIComponent(kisi.ad)}`} target="_blank">Zimmet ekranında aç</Link> : 'Geri alınması için İdari İşler\'e haber verin.'}
    </Bant></div>
  );
}

// Sunucunun adını verdiği alanın iletisi alanın altında durur; köşedeki bildirim kaybolunca da görünür.
function alanHatasi(hata: unknown, alan: string): string | undefined {
  return hata instanceof ApiHatasi && hata.govde.alan === alan ? hata.govde.mesaj : undefined;
}

interface FormOzellikleri {
  baslik: string;
  gonder: string;
  kapat: () => void;
  gonderiliyor: boolean;
  hazir: boolean;
  onGonder: () => void;
  children: ReactNode;
}

function Form({ baslik, gonder, kapat, gonderiliyor, hazir, onGonder, children }: FormOzellikleri) {
  const sunuldu = (o: FormEvent) => {
    o.preventDefault();
    if (hazir && !gonderiliyor) onGonder();
  };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form="tc-personel-form" disabled={!hazir} yukleniyor={gonderiliyor}>{gonder}</Dugme>
        </>
      )}
    >
      <form id="tc-personel-form" className="tc-personel-form" onSubmit={sunuldu}>{children}</form>
    </Pencere>
  );
}

export function KisiFormu({ kisi: canli, kisiler, kapat }: { kisi: KisiOzeti | null; kisiler: readonly KisiOzeti[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { kayit: kisi, yeni, al } = useAcilisKaydi(canli);
  const [ad, adYaz] = useState(kisi?.ad ?? '');
  const [sicilNo, sicilYaz] = useState(kisi?.sicilNo ?? '');
  const [gorev, gorevYaz] = useState(kisi?.gorev ?? '');
  // İK'ya bağlı kişide bu üç alan İK personel kartından gelir (1302 a); sunucu da değişikliği reddeder.
  const ozlukIk = kisi?.ozlukIk ?? false;
  const ozlukIpucu = ozlukIk
    ? `Ad, sicil no ve görev İK personel kartından gelir; İK'da değiştirin.${kisi?.ozlukCikisTarihi ? ` Çıkış: ${kisi.ozlukCikisTarihi}.` : ''}`
    : undefined;
  // Aynı ad yasak değildir; çift kayıt fark edilsin diye yalnız uyarılır.
  const ayniAdlilar = ozlukIk ? [] : ayniAdliKisiler(kisiler, ad, kisi?.id ?? null);
  const ayniAdUyarisi = ayniAdlilar.length === 0
    ? undefined
    : `Bu adla kayıtlı kişi var: ${ayniAdlilar.map((k) => (k.sicilNo === null ? k.ad : `${k.ad} (${k.sicilNo})`)).join(', ')}. Aynı kişi değilse sicil no ile ayırın.`;

  const kaydet = useMutation({
    // Ekleme tekrar korumalıdır: cevabı yitirilen gönderim aynı kimlikle yinelenir, ikinci kişi açılmaz.
    // Form her alanı gönderir: düzenleme gövdesi eksik alanı kabul etmez (KIS-9).
    mutationFn: (govde: Omit<KisiDuzenleGovdesi, 'surum'>) => (kisi === null
      ? tekrarKorumaliGonder((deneme) => api.post<KisiOzeti>('/kisiler', govde, deneme))
      : api.post<KisiOzeti>(`/kisiler/${kisi.id}/duzenle`, { ...govde, surum: kisi.surum } satisfies KisiDuzenleGovdesi)),
    onSuccess: (guncel) => {
      listeyeYaz(istemci, guncel);
      bildir('tamam', kisi === null ? 'Kişi eklendi.' : 'Kişi güncellendi.');
      kapat();
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      // Çakışma iletisi formdaki şerittedir; ayrıca bildirim çıksa telefonda şeritteki "Kaydı yenile"yi örter.
      if (!eskiSurumHatasiMi(hata)) bildir('hata', hataIletisi(hata, 'Kişi kaydedilemedi.'));
    },
  });

  const yenile = (k: KisiOzeti) => { al(k); adYaz(k.ad); sicilYaz(k.sicilNo ?? ''); gorevYaz(k.gorev ?? ''); kaydet.reset(); };
  return (
    <Form
      baslik={kisi === null ? 'Kişi ekle' : `Düzenle: ${kisi.ad}`}
      gonder="Kaydet"
      kapat={kapat}
      gonderiliyor={kaydet.isPending}
      hazir={ad.trim() !== ''}
      onGonder={() => kaydet.mutate({ ad, sicilNo, gorev })}
    >
      {eskiSurumHatasiMi(kaydet.error) && (
        <Bant ton="hata" {...(yeni ? { eylem: <Dugme simge="rotate" onClick={() => { yenile(yeni); }}>Kaydı yenile</Dugme> } : {})}>{hataIletisi(kaydet.error, 'Kişi kaydedilemedi.')}</Bant>
      )}
      <Girdi etiket="Ad" required value={ad} onChange={(o) => adYaz(o.target.value)} autoComplete="off" readOnly={ozlukIk} ipucu={ozlukIpucu ?? ayniAdUyarisi} />
      <Girdi etiket="Sicil no" hata={kaydet.variables?.sicilNo === sicilNo ? alanHatasi(kaydet.error, 'sicilNo') : undefined} value={sicilNo} onChange={(o) => sicilYaz(o.target.value)} autoComplete="off" readOnly={ozlukIk} />
      <Girdi etiket="Görev" value={gorev} onChange={(o) => gorevYaz(o.target.value)} autoComplete="off" readOnly={ozlukIk} />
      {kisi !== null && (
        <GecmisDugmesi kayitlar={[
          { tablo: 'kisi', anahtar: { id: kisi.id } },
          { tablo: 'kisi_rolu', anahtar: { kisi_id: kisi.id } },
          { tablo: 'kisi_islemi', anahtar: { kisi_id: kisi.id } },
        ]} />
      )}
    </Form>
  );
}

// Üçlü grup iletirken okunur (482 915); kişi PIN'i boşluksuz yazar.
function pinGrupla(pin: string): string {
  return pin.replace(/^(\d{3})(\d{3})$/, '$1 $2');
}

// Geçici PIN yalnız bu cevapla bir kez gelir; pencere kapanınca bir daha gösterilmez (sunucu yalnız özetini tutar).
function GeciciPinSonucu({ baslik, kullaniciAdi, pin, kapat }: { baslik: string; kullaniciAdi: string | null; pin: string; kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={<Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>}>
      <BilgiListesi satirlar={[
        ...(kullaniciAdi === null ? [] : [['Kullanıcı adı', kullaniciAdi] as const]),
        ['Geçici PIN', <strong key="pin" className="tc-personel-pin" aria-label={pin.split('').join(' ')}>{pinGrupla(pin)}</strong>] as const,
      ]} />
      <p className="tc-personel-not">PIN yalnız şimdi gösterilir; kişiye iletin. Kişi ilk girişte kendi PIN'ini belirler, geçici PIN'le oturum açılmaz.</p>
    </Pencere>
  );
}

export function HesapPenceresi({ kisi, kapat }: { kisi: KisiOzeti; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kullaniciAdi, adYaz] = useState(() => kullaniciAdiOner(kisi.ad));
  const [parola, parolaYaz] = useState('');
  const [parolaTekrar, parolaTekrarYaz] = useState('');
  const [rolId, rolYaz] = useState('');
  const [sonuc, sonucYaz] = useState<{ kullaniciAdi: string; pin: string } | null>(null);
  const roller = useQuery({ queryKey: anahtarlar.roller, queryFn: () => api.get<RollerCevabi>('/roller') });
  // Tüm yetkileri veren rol parolayla girer (ADR 0012); öteki rollerde geçici PIN sunucuda üretilir.
  const bayrakli = roller.data?.roller.find((r) => String(r.id) === rolId)?.yonetici === true;

  const ac = useMutation({
    mutationFn: (govde: HesapGovdesi) => api.post<HesapAcCevabi>(`/kisiler/${kisi.id}/hesap-ac`, govde),
    onSuccess: ({ geciciPin, ...guncel }) => {
      // PIN liste önbelleğine girmez; yalnız sonuç penceresinin yerel durumunda kalır.
      listeyeYaz(istemci, guncel);
      bildir('tamam', 'Hesap açıldı.');
      if (geciciPin !== null) sonucYaz({ kullaniciAdi: guncel.kullaniciAdi ?? kullaniciAdi, pin: geciciPin });
      else kapat();
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'Hesap açılamadı.'));
    },
  });

  if (sonuc !== null) return <GeciciPinSonucu baslik={`Hesap açıldı: ${kisi.ad}`} kullaniciAdi={sonuc.kullaniciAdi} pin={sonuc.pin} kapat={kapat} />;

  const parolaTamam = !bayrakli || (parola !== '' && parola === parolaTekrar);
  return (
    <Form
      baslik={`Hesap aç: ${kisi.ad}`}
      gonder="Hesabı aç"
      kapat={kapat}
      gonderiliyor={ac.isPending}
      hazir={kullaniciAdi.trim() !== '' && rolId !== '' && parolaTamam}
      onGonder={() => ac.mutate({ kullaniciAdi, rolId: Number(rolId), surum: kisi.surum, ...(bayrakli ? { parola } : {}) })}
    >
      {roller.isError && (
        <DurumKutusu durum="hata" mesaj={hataIletisi(roller.error, 'Roller alınamadı')} yenile={() => { void roller.refetch(); }} />
      )}
      {!kisi.aktif && <p className="tc-personel-not">Kişi pasif: hesap açılır ama kişi yeniden aktif yapılana kadar giriş yapamaz.</p>}
      <Girdi etiket="Kullanıcı adı" required value={kullaniciAdi} onChange={(o) => adYaz(o.target.value)} autoComplete="off" />
      <Secim
        etiket="Rol"
        required
        bosSecenek="Rol seçin"
        value={rolId}
        onChange={(o) => rolYaz(o.target.value)}
        secenekler={(roller.data?.roller ?? []).map((r) => ({ deger: String(r.id), baslik: r.ad }))}
      />
      {bayrakli ? (
        <>
          <p className="tc-personel-not">Bu rol tüm yetkileri verir; hesap parolayla girer, PIN verilmez. İlk parolayı siz belirleyin.</p>
          <Girdi etiket="İlk parola" type="password" required value={parola} onChange={(o) => parolaYaz(o.target.value)} autoComplete="new-password" />
          <Girdi
            etiket="Parola tekrarı"
            type="password"
            required
            value={parolaTekrar}
            onChange={(o) => parolaTekrarYaz(o.target.value)}
            autoComplete="new-password"
            hata={tekrarHatasi(parola, parolaTekrar)}
          />
        </>
      ) : rolId !== '' && (
        <p className="tc-personel-not">Parola yazmanız gerekmez: geçici PIN sistemce üretilir ve hesap açılınca bir kez gösterilir. Kişi ilk girişte kendi PIN'ini belirler.</p>
      )}
    </Form>
  );
}

// Tekrar alanı yalnız yazılmaya başlanınca uyarır: boş alan henüz hata değildir.
function tekrarHatasi(parola: string, tekrar: string): string | undefined {
  return tekrar !== '' && tekrar !== parola ? 'Parolalar aynı değil.' : undefined;
}

// Geçici PIN sunucuda üretilir ve bir kez gösterilir; kişi ilk girişte kendi PIN'ini belirler. Açık oturumları kapanır.
export function PinPenceresi({ kisi, kapat }: { kisi: KisiOzeti; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pin, pinYaz] = useState<string | null>(null);

  const ver = useMutation({
    mutationFn: () => api.post<PinVerCevabi>(`/kisiler/${kisi.id}/pin-ver`, { surum: kisi.surum } satisfies PinVerGovdesi),
    onSuccess: (cevap) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.kisiler });
      bildir('tamam', 'Geçici PIN verildi.');
      pinYaz(cevap.pin);
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'PIN verilemedi.'));
    },
  });

  if (pin !== null) return <GeciciPinSonucu baslik={`Geçici PIN: ${kisi.ad}`} kullaniciAdi={kisi.kullaniciAdi} pin={pin} kapat={kapat} />;

  return (
    <Form
      baslik={`${kisi.pinVar ? 'Yeni PIN ver' : 'PIN ver'}: ${kisi.ad}`}
      gonder="Geçici PIN üret"
      kapat={kapat}
      gonderiliyor={ver.isPending}
      hazir
      onGonder={() => ver.mutate()}
    >
      {kisi.pinVar
        ? <p className="tc-personel-not">Kişinin bugünkü PIN'i çalışmaz olur ve açık oturumları kapanır. Sistem yeni bir geçici PIN üretir; kişi ilk girişte kendi PIN'ini belirler.</p>
        : <p className="tc-personel-not">Bu kişi şu an parolayla giriyor. PIN verilince parolası çalışmaz; giriş ekranında PIN ile girer. Sistem geçici PIN üretir; kişi ilk girişte kendi PIN'ini belirler.</p>}
    </Form>
  );
}

// kendi: bekleme 401 döner ama oturum bitmemiştir (oturumBitirmez); oturumu açık kişi kendi parolasını eski parolasıyla değiştirir; değilse başkasınınki, eski parola sorulmaz.
export function ParolaPenceresi({ kisi, kendi, kapat }: { kisi: KisiOzeti; kendi: boolean; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [eski, eskiYaz] = useState('');
  const [yeni, yeniYaz] = useState('');
  const [yeniTekrar, yeniTekrarYaz] = useState('');

  const degistir = useMutation({
    mutationFn: () => (kendi
      ? api.post<unknown>('/hesabim/parola-degistir', { eskiParola: eski, yeniParola: yeni } satisfies KendiParolaGovdesi, { oturumBitirmez: true })
      : api.post<unknown>(`/kisiler/${kisi.id}/parola-degistir`, { yeniParola: yeni, surum: kisi.surum } satisfies ParolaGovdesi)),
    onSuccess: () => {
      // Parola kişinin sürümünü artırır; cevap kişiyi taşımadığı için liste yeniden okunur.
      void istemci.invalidateQueries({ queryKey: anahtarlar.kisiler });
      bildir('tamam', 'Parola değiştirildi.');
      kapat();
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'Parola değiştirilemedi.'));
    },
  });

  return (
    <Form
      baslik={kendi ? 'Parolamı değiştir' : `Parola değiştir: ${kisi.ad}`}
      gonder="Parolayı değiştir"
      kapat={kapat}
      gonderiliyor={degistir.isPending}
      hazir={yeni !== '' && yeni === yeniTekrar && (!kendi || eski !== '')}
      onGonder={() => degistir.mutate()}
    >
      {kendi && (
        <Girdi
          etiket="Eski parola"
          type="password"
          required
          value={eski}
          onChange={(o) => eskiYaz(o.target.value)}
          autoComplete="current-password"
        />
      )}
      <Girdi
        etiket="Yeni parola"
        type="password"
        required
        value={yeni}
        onChange={(o) => yeniYaz(o.target.value)}
        autoComplete="new-password"
      />
      <Girdi
        etiket="Parola tekrarı"
        type="password"
        required
        value={yeniTekrar}
        onChange={(o) => yeniTekrarYaz(o.target.value)}
        autoComplete="new-password"
        hata={tekrarHatasi(yeni, yeniTekrar)}
      />
    </Form>
  );
}
