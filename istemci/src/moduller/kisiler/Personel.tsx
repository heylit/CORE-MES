import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  KisiOzeti, PersonelCevabi, RolGovdesi, RolOzeti, RollerCevabi, SurumGovdesi,
} from '#paylasilan/sozlesme/kisiler.ts';
import {
  Dugme, DurumKutusu, Kart, OnayPenceresi, Pencere, Rozet, Secim, Tablo, kayitIziSutunu, useBildirim, useListeKipi,
  type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { HesapPenceresi, KisiFormu, ParolaPenceresi, PasifZimmetleri, PinPenceresi, eskiyseYenile, listeyeYaz } from './KisiPencereleri.tsx';
import { kisileriSuz, type DurumSuzgeci } from './suzme.ts';
import { KisiExcelMenusu } from './ExcelGirisi.tsx';
import './personel.css';

type Islem = 'rol-ata' | 'rol-al';

function RolPenceresi({ kisiId, kapat }: { kisiId: number; kapat: () => void }) {
  const oturum = useOturum();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secili, seciliYaz] = useState('');
  const kisiler = useQuery({ queryKey: anahtarlar.kisiler, queryFn: () => api.get<PersonelCevabi>('/kisiler') });
  const roller = useQuery({ queryKey: anahtarlar.roller, queryFn: () => api.get<RollerCevabi>('/roller') });
  const kisi = kisiler.data?.kisiler.find((k) => k.id === kisiId);

  const degistir = useMutation({
    mutationFn: ({ islem, rolId, surum }: { islem: Islem; rolId: number; surum: number }) =>
      api.post<KisiOzeti>(`/kisiler/${kisiId}/${islem}`, { rolId, surum } satisfies RolGovdesi),
    onSuccess: (guncel, { islem }) => {
      istemci.setQueryData<PersonelCevabi>(anahtarlar.kisiler, (onceki) =>
        onceki && { kisiler: onceki.kisiler.map((k) => (k.id === guncel.id ? { ...k, ...guncel } : k)) });
      // Kendi rolü değişen kişinin menüsü ve düğmeleri sunucudaki yeni yetkiyle yenilenir.
      if (guncel.id === oturum.data?.id) void istemci.invalidateQueries({ queryKey: ortakAnahtarlar.oturum });
      if (islem === 'rol-ata') seciliYaz('');
      bildir('tamam', islem === 'rol-ata' ? 'Rol atandı.' : 'Rol alındı.');
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'Rol değişikliği yapılamadı.'));
    },
  });

  const [bekleyen, onayBekleyen] = useState<RolOzeti | null>(null);
  const sahipOlunmayan = (roller.data?.roller ?? []).filter((r) => !kisi?.roller.some((s) => s.id === r.id));

  return (
    <Pencere acik kapat={kapat} baslik={kisi ? `Roller: ${kisi.ad}` : 'Roller'} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      {(kisiler.isPending || roller.isPending) && <DurumKutusu durum="yukleniyor" />}
      {(kisiler.isError || roller.isError) && (
        <DurumKutusu
          durum="hata"
          mesaj={hataIletisi(kisiler.error ?? roller.error, 'Roller alınamadı')}
          yenile={() => { void kisiler.refetch(); void roller.refetch(); }}
        />
      )}
      {kisi && roller.data && (
        <>
          {kisi.roller.length === 0 && <p className="tc-personel-not">Bu kişinin rolü yok.</p>}
          <ul className="tc-personel-liste" aria-label="Kişinin rolleri">
            {kisi.roller.map((rol) => (
              <li key={rol.id} className="tc-personel-satir">
                <span className="tc-personel-rol">{rol.ad}</span>
                <Dugme
                  simge="minus"
                  aria-label={`${rol.ad} rolünü al`}
                  disabled={degistir.isPending}
                  onClick={() => {
                    // Tüm yetkileri veren rol tek dokunuşla alınmaz.
                    if (rol.yonetici === true) onayBekleyen(rol);
                    else degistir.mutate({ islem: 'rol-al', rolId: rol.id, surum: kisi.surum });
                  }}
                >
                  Al
                </Dugme>
              </li>
            ))}
          </ul>
          <div className="tc-personel-ekle">
            <Secim
              etiket="Atanacak rol"
              bosSecenek="Rol seçin"
              value={secili}
              onChange={(o) => seciliYaz(o.target.value)}
              secenekler={sahipOlunmayan.map((r) => ({ deger: String(r.id), baslik: r.ad }))}
            />
            <Dugme
              tur="birincil"
              simge="plus"
              disabled={secili === ''}
              yukleniyor={degistir.isPending}
              onClick={() => degistir.mutate({ islem: 'rol-ata', rolId: Number(secili), surum: kisi.surum })}
            >
              Ata
            </Dugme>
          </div>
        </>
      )}
      <OnayPenceresi
        acik={bekleyen !== null}
        baslik="Rol alınsın mı?"
        onayMetni="Rolü al"
        tehlikeli
        yukleniyor={degistir.isPending}
        vazgec={() => onayBekleyen(null)}
        onayla={() => {
          if (bekleyen === null || kisi === undefined) return;
          degistir.mutate({ islem: 'rol-al', rolId: bekleyen.id, surum: kisi.surum }, { onSettled: () => onayBekleyen(null) });
        }}
      >
        <p>Bu rol bütün yetkileri verir. {kisi?.ad} kişisinden alınsın mı?</p>
      </OnayPenceresi>
    </Pencere>
  );
}

// Rol x işlem tek yerde, Ayarlar > Yetki ve güvenlik bölümünde görülür ve değiştirilir (KIS-8 a); Personel oraya bağlantı verir.
const YETKILER_YOLU = '/ayarlar?bolum=yetki&konu=roller';

type Pencere = { tur: 'form' | 'hesap' | 'parola' | 'pin' | 'rol'; kisiId: number | null };

// Ctrl K'den gelen istek (kart #1236): `?yeni=1` boş formu, `?kisi=<id>` o kişinin düzenleme formunu dolu açar; eski
// `?gorunum=matris` bağlantısı rol yöneteni Ayarlar > Yetki ve güvenlik bölümüne götürür. `?kisi=<id>&hesap=1` (İK'da açılan kişi, 1878 a)
// girişsiz kişinin hesap penceresini açar. Yazma yine formun kendi ucundadır; yetkisi olmayana pencere açılmaz.
const ISTEK_ANAHTARLARI = ['yeni', 'kisi', 'gorunum', 'hesap'] as const;

// Bayrak yalnız kisiler.rol-yonet sahibine görünür; bilinmiyorsa düğme kalır, sunucu reddeder. Bayraklı kişinin kaydını
// yalnız bayraklı kullanıcı düzenler.
const DURUM_SECENEKLERI = [
  { deger: 'tumu', baslik: 'Tümü' },
  { deger: 'aktif', baslik: 'Aktif', simge: 'check' },
  { deger: 'pasif', baslik: 'Pasif', simge: 'stop' },
] as const;

const bayrakli = (k: KisiOzeti): boolean => k.roller.some((r) => r.yonetici === true);

export function Personel() {
  const oturum = useOturum();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const islemler = oturum.data?.islemler ?? [];
  const yazabilir = islemler.includes('kisiler.yaz');
  const yonetebilir = islemler.includes('kisiler.rol-yonet');
  const parolaDegistirebilir = islemler.includes('kisiler.parola-degistir');
  const oturumKapatabilir = islemler.includes('kisiler.oturum-kapat');
  const kisiler = useQuery({ queryKey: anahtarlar.kisiler, queryFn: () => api.get<PersonelCevabi>('/kisiler') });
  const [acik, acikYaz] = useState<Pencere | null>(null);
  const [pasifeAlinacak, pasifeAlinacakYaz] = useState<KisiOzeti | null>(null);
  const [oturumuKapanacak, oturumuKapanacakYaz] = useState<KisiOzeti | null>(null);
  const [ara, araYaz] = useAdresAramasi();
  const [durum, durumYaz] = useState<DurumSuzgeci>('tumu');

  const secili = acik?.kisiId == null ? null : kisiler.data?.kisiler.find((k) => k.id === acik.kisiId) ?? null;
  const kapat = () => acikYaz(null);

  const [istek, istekYaz] = useSearchParams();
  const git = useNavigate();
  useEffect(() => {
    if (!ISTEK_ANAHTARLARI.some((a) => istek.has(a)) || !oturum.data || !kisiler.data) return;
    const kisiId = Number(istek.get('kisi'));
    const hedef = Number.isInteger(kisiId) && kisiId > 0 ? kisiler.data.kisiler.find((k) => k.id === kisiId) : undefined;
    if (istek.get('gorunum') === 'matris' && yonetebilir) { void git(YETKILER_YOLU, { replace: true }); return; }
    if (istek.get('yeni') === '1' && yazabilir) acikYaz({ tur: 'form', kisiId: null });
    else if (istek.get('hesap') === '1' && hedef !== undefined && yonetebilir && !hedef.girisVar) acikYaz({ tur: 'hesap', kisiId: hedef.id });
    else if (hedef !== undefined && yazabilir && !hedef.korumali) acikYaz({ tur: 'form', kisiId: hedef.id });
    // İstek bir kez uygulanır; geri tuşu ya da yenileme pencereyi yeniden açmaz.
    istekYaz((o) => { const y = new URLSearchParams(o); for (const a of ISTEK_ANAHTARLARI) y.delete(a); return y; }, { replace: true });
  }, [istek, istekYaz, git, oturum.data, kisiler.data, yazabilir, yonetebilir]);

  const durumDegistir = useMutation({
    mutationFn: ({ kisi, islem }: { kisi: KisiOzeti; islem: 'pasife-al' | 'aktif-yap' }) =>
      api.post<KisiOzeti>(`/kisiler/${kisi.id}/${islem}`, { surum: kisi.surum } satisfies SurumGovdesi),
    onSuccess: (guncel, { islem }) => {
      listeyeYaz(istemci, guncel);
      bildir('tamam', islem === 'pasife-al' ? 'Kişi pasife alındı.' : 'Kişi yeniden aktif yapıldı.');
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'Durum değiştirilemedi.'));
    },
  });

  // 2288-1 a: kişi pasife alınmadan bütün oturumları düşer (kayıp telefon); girişi kalır, yeniden girebilir.
  const oturumlariKapat = useMutation({
    mutationFn: (kisi: KisiOzeti) => api.post<unknown>(`/kisiler/${kisi.id}/oturumlari-kapat`, { surum: kisi.surum } satisfies SurumGovdesi),
    onSuccess: (_cevap, kisi) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.kisiler });
      bildir('tamam', `${kisi.ad} için bütün oturumlar kapatıldı.`);
    },
    onError: (hata) => {
      eskiyseYenile(istemci, hata);
      bildir('hata', hataIletisi(hata, 'Oturumlar kapatılamadı.'));
    },
  });

  // Pasife almak kişinin girişini kapatır: yanlış satıra dokunuş sormadan uygulanmaz.
  const pasifeAl = (kisi: KisiOzeti) => pasifeAlinacakYaz(kisi);

  const kip = useListeKipi();
  const sutunlar: Sutun<KisiOzeti>[] = [
    {
      anahtar: 'ad',
      baslik: 'Ad', sabit: 'sol',
      // Sicil no ve görev adın altında ikinci satırdır: ayrı sütunlar tabloyu masaüstünde karta düşürüyordu.
      hucre: (k) => (
        <span className="tc-personel-ad">
          <span>{k.ad}</span>
          {(k.sicilNo !== null || k.gorev !== null) && (
            <span className="tc-personel-alt">{[k.sicilNo, k.gorev].filter((d) => d !== null).join(' · ')}</span>
          )}
        </span>
      ),
    },
    {
      anahtar: 'durum',
      baslik: 'Durum',
      // Hesabı olup İK personel kartına bağlı olmayan kişi işaretlenir (1878 a); bağı İK kartındaki "TMI kullanıcısı" kurar.
      hucre: (k) => (
        <span className="tc-personel-roller">
          <Rozet ton={k.aktif ? 'tamam' : 'pasif'}>{k.aktif ? 'Aktif' : 'Pasif'}</Rozet>
          {k.aktif && k.girisVar && !k.ozlukIk && <span title="Bağı İK personel kartındaki CORE kullanıcısı alanı kurar."><Rozet ton="uyari">İK kartı yok</Rozet></span>}
        </span>
      ),
    },
    {
      anahtar: 'giris',
      baslik: 'Giriş',
      // Kullanıcı adı en çok 40 karakterdir ve bölünürse okunmaz; ad sütunundaki bölünme kuralı buraya uygulanmaz.
      kirilmaz: true,
      // Kullanıcı adı yalnız rol yönetene gelir; ötekine giriş türü tek başına kalır.
      hucre: (k) => {
        const tur = !k.girisVar ? 'Yok' : k.pinVar ? 'PIN' : 'Parola';
        if (k.kullaniciAdi === null) return tur;
        return (
          <span className="tc-personel-ad">
            <span className="mono">{k.kullaniciAdi}</span>
            <span className="tc-personel-alt">{tur}</span>
          </span>
        );
      },
    },
    {
      anahtar: 'roller',
      baslik: 'Roller',
      hucre: (k) => k.roller.length === 0
        ? null
        : <span className="tc-personel-roller">{k.roller.map((r) => <Rozet key={r.id}>{r.ad}</Rozet>)}</span>,
    },
  ];
  sutunlar.push(kayitIziSutunu<KisiOzeti>((k) => k.iz), {
    anahtar: 'islem',
    baslik: 'İşlem',
    sabit: 'sag',
    hizala: 'sag',
    kirilmaz: true,
    hucre: (k) => {
      const kendisi = k.id === oturum.data?.id;
      return (
        <span className="tc-personel-satir-islem">
          {/* Bayraklı kişinin kaydında yapılamayan işlemin düğmesi gösterilmez; sunucu korumalı satırı işaretler. */}
          {yazabilir && !k.korumali && (
            <Dugme simge="edit" aria-label={`${k.ad} düzenle`} title="Düzenle" onClick={() => acikYaz({ tur: 'form', kisiId: k.id })} />
          )}
          {yazabilir && k.aktif && !kendisi && !k.korumali && (
            <Dugme
              simge="stop"
              aria-label={`${k.ad} pasife al`}
              title="Pasife al"
              disabled={durumDegistir.isPending}
              onClick={() => pasifeAl(k)}
            />
          )}
          {yazabilir && !k.aktif && !k.korumali && (
            <Dugme
              simge="check"
              aria-label={`${k.ad} yeniden aktif yap`}
              title="Yeniden aktif yap"
              disabled={durumDegistir.isPending}
              onClick={() => durumDegistir.mutate({ kisi: k, islem: 'aktif-yap' })}
            />
          )}
          {oturumKapatabilir && k.girisVar && k.aktif && !kendisi && !k.korumali && (
            <Dugme
              simge="logout"
              aria-label={`${k.ad} bütün oturumlarını kapat`}
              title="Bütün oturumları kapat"
              disabled={oturumlariKapat.isPending}
              onClick={() => oturumuKapanacakYaz(k)}
            />
          )}
          {yonetebilir && !k.girisVar && (
            <Dugme simge="plus" aria-label={`${k.ad} hesap aç`} title="Hesap aç" onClick={() => acikYaz({ tur: 'hesap', kisiId: k.id })} />
          )}
          {k.girisVar && (kendisi || (parolaDegistirebilir && !k.korumali)) && (
            <Dugme
              simge="lock"
              aria-label={kendisi ? 'Parolamı değiştir' : `${k.ad} parolasını değiştir`}
              title={kendisi ? 'Parolamı değiştir' : 'Parola değiştir'}
              onClick={() => acikYaz({ tur: 'parola', kisiId: k.id })}
            />
          )}
          {k.girisVar && !kendisi && parolaDegistirebilir && !bayrakli(k) && (
            <Dugme
              simge="grid"
              aria-label={`${k.ad} için PIN ver`}
              title={k.pinVar ? 'Yeni PIN ver' : 'PIN ver'}
              onClick={() => acikYaz({ tur: 'pin', kisiId: k.id })}
            />
          )}
          {yonetebilir && (
            <Dugme simge="user" aria-label={`${k.ad} rollerini düzenle`} title="Roller" onClick={() => acikYaz({ tur: 'rol', kisiId: k.id })} />
          )}
        </span>
      );
    },
  });

  return (
    <Kart
      baslik="Personel"
      sag={(
        <span className="tc-personel-islemler">
          {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => acikYaz({ tur: 'form', kisiId: null })}>Kişi ekle</Dugme>}
          {yonetebilir && <Dugme simge="lock" onClick={() => { void git(YETKILER_YOLU); }}>Yetkiler</Dugme>}
          {yazabilir && <KisiExcelMenusu kisiler={kisiler.data?.kisiler} />}
          <Dugme simge="rotate" aria-label="Yenile" onClick={() => { void kisiler.refetch(); }} yukleniyor={kisiler.isFetching} />
        </span>
      )}
    >
      {kisiler.isPending && <DurumKutusu durum="yukleniyor" />}
      {kisiler.isError && (
        <DurumKutusu durum="hata" mesaj={hataIletisi(kisiler.error, 'Kişiler alınamadı')} yenile={() => { void kisiler.refetch(); }} />
      )}
      {kisiler.data && (
        <Tablo
          etiket="Kişiler"
          kip={kip}
          sutunlar={sutunlar}
          satirlar={kisileriSuz(kisiler.data.kisiler, ara, durum)}
          satirAnahtari={(k) => k.id}
          bosMesaj={ara.trim() === '' && durum === 'tumu' ? 'Kişi yok' : 'Bu aramada kişi yok'}
          arac={{
            arama: { deger: ara, degistir: araYaz, etiket: 'Ara', yerTutucu: 'Ad, sicil no, görev ara' },
            suzgec: { etiket: 'Durum', secenekler: DURUM_SECENEKLERI, secili: durum, sec: (d) => durumYaz(d as DurumSuzgeci) },
          }}
        />
      )}
      {yazabilir && acik?.tur === 'form' && (acik.kisiId === null || secili !== null) && (
        <KisiFormu key={acik.kisiId ?? 'yeni'} kisi={secili} kisiler={kisiler.data?.kisiler ?? []} kapat={kapat} />
      )}
      {yonetebilir && acik?.tur === 'hesap' && secili !== null && <HesapPenceresi key={secili.id} kisi={secili} kapat={kapat} />}
      {acik?.tur === 'parola' && secili !== null && (
        <ParolaPenceresi kisi={secili} kendi={secili.id === oturum.data?.id} kapat={kapat} />
      )}
      {acik?.tur === 'pin' && secili !== null && <PinPenceresi kisi={secili} kapat={kapat} />}
      {yonetebilir && acik?.tur === 'rol' && acik.kisiId !== null && <RolPenceresi kisiId={acik.kisiId} kapat={kapat} />}
      <OnayPenceresi
        acik={pasifeAlinacak !== null}
        baslik="Pasife alınsın mı?"
        onayMetni="Pasife al"
        tehlikeli
        yukleniyor={durumDegistir.isPending}
        vazgec={() => pasifeAlinacakYaz(null)}
        onayla={() => {
          if (pasifeAlinacak === null) return;
          durumDegistir.mutate({ kisi: pasifeAlinacak, islem: 'pasife-al' }, { onSettled: () => pasifeAlinacakYaz(null) });
        }}
      >
        <p>
          {pasifeAlinacak?.roller.some((r) => r.yonetici === true)
            ? `${pasifeAlinacak.ad} bütün yetkileri veren role sahip. Pasife alınırsa girişi kapanır.`
            : pasifeAlinacak?.girisVar
              ? `${pasifeAlinacak.ad} pasife alınırsa girişi kapanır.`
              : `${pasifeAlinacak?.ad ?? ''} pasife alınacak.`}
        </p>
        {pasifeAlinacak !== null && <PasifZimmetleri kisi={pasifeAlinacak} />}
      </OnayPenceresi>
      <OnayPenceresi
        acik={oturumuKapanacak !== null}
        baslik="Bütün oturumlar kapatılsın mı?"
        onayMetni="Oturumları kapat"
        tehlikeli
        yukleniyor={oturumlariKapat.isPending}
        vazgec={() => oturumuKapanacakYaz(null)}
        onayla={() => {
          if (oturumuKapanacak === null) return;
          oturumlariKapat.mutate(oturumuKapanacak, { onSettled: () => oturumuKapanacakYaz(null) });
        }}
      >
        <p>{`${oturumuKapanacak?.ad ?? ''} bütün cihazlardan çıkarılır. Hesabı açık kalır; yeniden girebilir.`}</p>
      </OnayPenceresi>
    </Kart>
  );
}
