// Başka istemci modülünün gömdüğü parçalar: Logo geçişi sayfası (malzemeler) cariler sekmesini buradan alır (3343).
export { LogoCariGecisi } from './LogoCariGecisi.tsx';
// 4515 D4: firma aramalarının Logo satırları ve alma formu; main.tsx ortak yuvaya kurar (firmaLogoParcalariniKur), testler de aynı nesneyi kurar.
export { FIRMA_LOGO_PARCALARI } from './FirmaLogoParcalari.tsx';
// 4524 D0: Satın alma ve Kalite Merkezi firma kartına sekme, listeye sütun kurar; main.tsx firmaParcalariniKur ile açılışta kurar.
export { firmaParcalariniKur, type FirmaKarneParcasi, type FirmaParcalari, type FirmaSekmesi, type FirmaSutunKumesi } from './firma-yuvasi.ts';
