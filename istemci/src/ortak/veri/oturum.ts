import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { SAYFALAR, sayfaGorunurMu, type Sayfa } from '#paylasilan/sayfalar.ts';
import type { GorunumCevabi, KurumLogosuCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { CikisCevabi, GirisGovdesi, OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { ApiHatasi, OTURUM_BITTI, api } from './api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { gosteriBitir, gosteriKur } from './gorunum.ts';
import { GIRIS_LOGOSU_ADRESI } from './kurum-logosu.ts';
import { karsilamaSifirla } from './karsilama.ts';
import { cikisDuyur } from './pencereler.ts';

export type { Kullanici };

// Menü yalnız sayfanın kendi işleminden süzülür: veri okuma yetkisi sayfayı menüye getirmez,
// menüde görünmek de veri yetkisi vermez; o karar sunucudadır.
export function gorunurSayfalar(kullanici: Kullanici): readonly Sayfa[] {
  return SAYFALAR.filter((s) => sayfaGorunurMu(s, kullanici.islemler));
}

// 1930: giriş ekranı istasyonda kartla açılır. Cihazın istasyon olduğunu sunucu çerezden bilir; oturum yokken istemci bilemez, bu yüzden
// istasyon profilli oturum açıldığında tarayıcı hatırlar, başka profilde unutur. İşaret yalnız ilk görünümü seçer: yanlış işaret
// sunucunun reddettiği bir kart denemesinden öte bir şey açmaz.
export const GIRIS_YONTEMI_ANAHTARI = 'tmi.giris.yontem';
export function girisYonteminiHatirla(kullanici: Kullanici | null): void {
  if (kullanici?.cihazProfili === undefined) return;
  try {
    if (kullanici.cihazProfili === 'istasyon') window.localStorage.setItem(GIRIS_YONTEMI_ANAHTARI, 'kart');
    else if (window.localStorage.getItem(GIRIS_YONTEMI_ANAHTARI) === 'kart') window.localStorage.removeItem(GIRIS_YONTEMI_ANAHTARI);
  } catch {
    // Saklanamazsa giriş ekranı PIN ile açılır; kart yine arka planda okunur.
  }
}

// Açık oturumu kendi isteği dışında kapanan kişi (yönetici kapattı ya da süresi doldu) giriş ekranında nedenini görür. İşaret yalnız bu
// sekmenin belleğindedir: yenilenen sayfada ve yeni girişte kalkar.
let oturumKapandi = false;
export const oturumKapandiMi = (): boolean => oturumKapandi;
export function oturumKapandiYaz(kapandi: boolean): void { oturumKapandi = kapandi; }

export function useOturum() {
  const istemci = useQueryClient();
  // Herhangi bir istek 401 dönerse oturum sunucuda bitmiştir; giriş ekranına düşmek için yeniden sorulur. Oturum düşünce açık
  // sorguların hepsi aynı anda 401 alır (4480 D3): süren denetim iptal edilip yeniden başlatılmaz, hepsi tek denetimde birleşir;
  // oturumun zaten kapalı bilindiği an da yeniden sorulmaz.
  useEffect(() => {
    const bitti = () => {
      if (istemci.getQueryData(anahtarlar.oturum) === null) return;
      void istemci.invalidateQueries({ queryKey: anahtarlar.oturum }, { cancelRefetch: false });
    };
    window.addEventListener(OTURUM_BITTI, bitti);
    return () => window.removeEventListener(OTURUM_BITTI, bitti);
  }, [istemci]);

  return useQuery({
    queryKey: anahtarlar.oturum,
    queryFn: async () => {
      const { kullanici } = await api.get<OturumCevabi>('/oturum');
      // Oturumsuz geçen her an karşılama işaretini siler: oturumu biten (401) ya da çıkan kişi sonraki girişte yeniden karşılanır.
      // Giriş ekranı oturumu kendisi yazar; işaret bu yüzden girişte değil oturum kalkınca silinir.
      // Oturum bitince (401 ya da başka sekmede çıkış) önceki kullanıcının verisi önbellekte kalmaz: aynı tarayıcıda
      // sonra giren kişi, kendi verisi gelene kadar ötekinin kayıtlarını görmez. Oturum sorgusu kendi cevabıyla yazılır.
      if (kullanici === null) {
        if (istemci.getQueryData<Kullanici | null>(anahtarlar.oturum)) oturumKapandiYaz(true);
        karsilamaSifirla();
        istemci.removeQueries({ predicate: (q) => q.queryKey[0] !== anahtarlar.oturum[0] });
        istemci.getMutationCache().clear();
      }
      girisYonteminiHatirla(kullanici);
      return kullanici;
    },
    staleTime: Infinity,
  });
}

// Sunucu aynı cihaz adresinden aynı anda tek giriş denemesini işler; ötekine parolaya bakmadan ve kayıt yazmadan 429 döner.
// Vardiya başında aynı adresi paylaşan cihazlar (ortak ağ, vekil) birbirine çarpınca kullanıcı hata görmesin diye yalnız bu
// cevap kısa, rastgele beklemeyle yeniden denenir: yeniden deneme sayaçlara dokunmaz, hatalı deneme ve bekleme olduğu gibi döner.
export const GIRIS_YENIDEN_DENEME = 3;
export const GIRIS_BEKLEME_MS = { enAz: 1000, enCok: 2000 } as const;

export function girisCakismasiMi(hata: unknown): boolean {
  return hata instanceof ApiHatasi && hata.durum === 429 && hata.govde.kod === 'COK_ISTEK';
}

function rastgeleBekle(): Promise<void> {
  const ms = GIRIS_BEKLEME_MS.enAz + Math.random() * (GIRIS_BEKLEME_MS.enCok - GIRIS_BEKLEME_MS.enAz);
  return new Promise((coz) => { setTimeout(coz, ms); });
}

export async function girisiYenidenDene<T>(istek: () => Promise<T>, bekle: () => Promise<void> = rastgeleBekle): Promise<T> {
  for (let deneme = 0; ; deneme += 1) {
    try {
      return await istek();
    } catch (hata) {
      if (deneme >= GIRIS_YENIDEN_DENEME || !girisCakismasiMi(hata)) throw hata;
      await bekle();
    }
  }
}

export function useGiris() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: GirisGovdesi) => girisiYenidenDene(() => api.post<OturumCevabi>('/oturum/giris', govde, { oturumBitirmez: true })),
    onSuccess: (cevap) => { istemci.setQueryData(anahtarlar.oturum, cevap.kullanici); },
  });
}

export type CikisKancasi = () => void | Promise<void>;
const cikisKancalari = new Set<CikisKancasi>();

// Modül, sayfası açık olmasa da çıkışta cihazdaki verisini silebilsin diye kaydolur (Arkon, karar 102 a). Dönen işlev kaydı bırakır.
// Kanca sunucu çıkışı onayladıktan sonra çalışır; beklenmez ve hatası yutulur: bir modülün kusuru çıkışı durdurmaz.
export function cikistaCalistir(kanca: CikisKancasi): () => void {
  cikisKancalari.add(kanca);
  return () => { cikisKancalari.delete(kanca); };
}

export function cikisKancalariniCalistir(): void {
  for (const kanca of [...cikisKancalari]) {
    try {
      void Promise.resolve(kanca()).catch(() => undefined);
    } catch {
      // Bir kancanın hatası ötekileri atlatmasın.
    }
  }
}

export function useCikis() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<CikisCevabi> => { await api.post('/oturum/cikis'); },
    // Gösteri düğmeye basıldığı anda başlar, sunucunun cevabını beklemez; çıkış olmazsa kalkar ve hata görünür.
    onMutate: () => {
      const gorunum = istemci.getQueryData<GorunumCevabi>(anahtarlar.gorunum);
      const logo = istemci.getQueryData<KurumLogosuCevabi>(anahtarlar.kurumLogosu)?.logo ?? GIRIS_LOGOSU_ADRESI;
      if (gorunum !== undefined) gosteriKur(gorunum.acilis, gorunum.acilisSuresi, logo, false);
    },
    onError: () => { gosteriBitir(); },
    // Önceki kullanıcının verisi sonraki girişe sızmasın diye bütün önbellek boşaltılır.
    onSuccess: () => {
      cikisKancalariniCalistir();
      karsilamaSifirla();
      istemci.clear();
      istemci.setQueryData(anahtarlar.oturum, null);
      cikisDuyur();
    },
  });
}
