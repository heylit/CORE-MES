import { z } from 'zod';

// 5349: kararı bekleyen hatalı parçanın yeri. ayrilmadi: parçanın payı hâlâ sağlam lottadır (eski kayıt ya da stoksuz doğmuş lot). Parça birden
// çok yerdeyse kaliteye en uzak olan yazılır: iş bitmemiştir. ad: parçanın durduğu yer; hedef: yoldaysa gittiği yer.
export const HATALI_YERLERI = ['ayrilmadi', 'istasyonda', 'yolda', 'kalitede', 'karantinada'] as const;
export const hataliYeri = z.object({ durum: z.enum(HATALI_YERLERI), ad: z.string().nullable(), hedef: z.string().nullable(), teslimNo: z.string().nullable() });
export type HataliYeri = z.output<typeof hataliYeri>;
