// Başka modül ekranlarının ithal edebildiği tek dosya (597 a, 616 b): Arkon kalite istasyonu ve Hazırlık teknik resmi ortak çizim parçasıyla
// (istemci/src/ortak/cizim) gösterir; Kalite Merkezi'nin balon ve ölçüm kaydını o parçanın biçimine buradaki çeviriciler çevirir.
// Plan ve balon yazımı burada değildir; ölçüm ve numune kararı sunucudaki kalite-merkezi/disari.ts ile yazılır.
export { cizimBalonu, cizimOlcumleri, sonOlcumler } from './studyo/kurallar.ts';
export { useEmirNumuneleri, useEmirOlcumleri, useIlkParcaKaynagi, useResimDosyasi, useStudyoParcalari, useStudyoParcasi } from './studyo/veri.ts';
// 3689-2: rota ekranındaki salt okunur ilk parça satırı stüdyoda parçanın planını açar.
// 3895 a (dar yol): parçanın stüdyo kaydını (plan, balon, numune) Hazırlık'ı açan da okur; sunucuda aynı liste (kalite-merkezi uclar.ts).
export const KM_PARCA_OKUMA = ['kalite-merkezi.oku', 'arkon.hazirlik', 'arkon.planlama', 'arkon.yonetici'] as const;
export const kmParcaOkunur = (y: { var: (islem: (typeof KM_PARCA_OKUMA)[number]) => boolean }): boolean => KM_PARCA_OKUMA.some((i) => y.var(i));
export const studyoParcaYolu = (malzemeNo: number): string => `/kalite-merkezi/resimler?parca=${String(malzemeNo)}`;
// Kalite formu (798): Arkon terminali "Ölç" ile aynı formu açar; ölçüm tek kayıttır, yazımı açan verir.
export { KaliteFormu, type OlcumYazici, type OlcumYazimi } from './studyo/KaliteFormu.tsx';
// 2196: kalite istasyonu terminali Bugün kararlarını ve "terminalde doldurulur" işaretli formları buradan alır; uç ve yetki aynıdır.
export {
  adimEksigi, bosIcerik, formAdimlari, kararEksigi, KM_CIDDIYETLER, terminalFormEksikleri, terminalFormKaydi, terminalFormSonucu,
  useKaliteKarari, useKaliteKuyrugu, useKurulKipleri, useTerminalFormlari,
  type Ciddiyet, type FormAdimi, type FormBaglami, type GerekceliKarar, type GirisBekleyeni, type HataliBekleyeni, type HataliKarari,
  type IlkParcaBekleyeni, type KaliteKarari, type KaliteKuyrugu, type TerminalFormlari, type TerminalFormu,
} from './terminal.ts';
export { ilkParcaGerekceIster, ilkParcaOlcuOzeti, ilkParcaPeriyodikBekliyor, PERIYODIK_BEKLER, PERIYODIK_YERI } from './ilk-parca-olcusu.ts';
export { imzaBekler, kararIletisi, kurulKarariMetni, sokmeUyarisi } from './yeni/hatali/ortak.ts';
// 5349: hatalı parçanın yeri terminalde de aynı sözle yazar.
export { gonderMetni, kaliteyeVerilmedi, terminalYerRozeti } from './yeni/hatali/hatali-yeri.ts';
export { LISTE_YANITLARI, type FormIcerigi, type ListeYaniti } from './yeni/formlar/dsl.ts';
export type { FormKaydi } from './yeni/tipler.ts';
// 4524 D3: firma kartının Kalite bilgileri sekmesi; main.tsx musteri-tedarikci yuvasına kurar.
export { KALITE_FIRMA_PARCALARI } from './firma-karti/parcalar.ts';
