import { z } from 'zod';

// 5349: kararı bekleyen hatalı parçanın yeri. ayrilmadi: parçanın payı hâlâ sağlam lottadır (eski kayıt ya da stoksuz doğmuş lot). Parça birden
// çok yerdeyse kaliteye en uzak olan yazılır: iş bitmemiştir. ad: parçanın durduğu yer; hedef: yoldaysa gittiği yer.
// zaman: yoldaysa gönderildiği, kalitedeyse alındığı an. teslim: yoldaki teslimin geri çekilmesi için.
export const HATALI_YERLERI = ['ayrilmadi', 'istasyonda', 'yolda', 'kalitede', 'karantinada'] as const;
export const hataliYeri = z.object({
  durum: z.enum(HATALI_YERLERI), ad: z.string().nullable(), hedef: z.string().nullable(), teslimNo: z.string().nullable(), zaman: z.string().nullable(),
  teslim: z.object({ id: z.number().int(), surum: z.number().int() }).nullable(),
});
export type HataliYeri = z.output<typeof hataliYeri>;

// Kararı verilmiş parçanın sonraki yeri. istasyon-bekliyor: rework adımının istasyonunu planlama seçecek; gonderilebilir: seçildi, parça yola
// çıkmadı; ulasti: karardan sonraki istasyonundadır (kabulde kararın açtığı teslim alındı). yer: durduğu ya da yola çıktığı yer.
// teslimId: yalnız yoldayken; o teslimin etiketi basılır. reddiBozuldu: reddedilenin bir kısmı ya da hepsi sonradan bırakıldı,
// hatalı etiketi geçersizdir.
// islenecekIstasyonId: ulaşan parça bu istasyonda durur ve reworkünün sıradaki adımı burada bitmemiştir.
export const HATALI_SONRAKI_YERLERI = ['istasyon-bekliyor', 'fason', 'gonderilebilir', 'yolda', 'ulasti', 'red'] as const;
export const hataliSonrakiYeri = z.object({ durum: z.enum(HATALI_SONRAKI_YERLERI), yer: z.string().nullable(), hedef: z.string().nullable(), teslimNo: z.string().nullable(), teslimId: z.number().int().optional(), reddiBozuldu: z.boolean().optional(), islenecekIstasyonId: z.number().int().optional() });
export type HataliSonrakiYeri = z.output<typeof hataliSonrakiYeri>;
