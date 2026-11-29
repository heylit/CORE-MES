import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 3848-5 (APQP alt aracı): proses yeterliliği (Cp, Cpk, Pp, Ppk) tablosu. Bir resmin (revizyonun) her balonu için emirlerde girilen
// sayısal ölçümler (son KM_YETERLILIK_OLCUM_SINIRI tanesi, zaman sırasıyla) okunur; hesap istemcide SPC ekranının kuralıyla yapılır.
export const KM_YETERLILIK_OLCUM_SINIRI = 250;

export const kmYeterlilikSorgusu = z.object({ resimId: z.coerce.number<number>().int().positive().max(2147483647) });

export const kmYeterlilikBalonu = z.object({
  no: z.number().int(),
  degerler: z.array(z.number()),
  emirSayisi: z.number().int(),
  ilk: zamanSemasi.nullable(),
  son: zamanSemasi.nullable(),
  // Sınırdan çok ölçüm varsa true: değerler sondakilerdir.
  kirpildi: z.boolean(),
});
export type KmYeterlilikBalonu = z.output<typeof kmYeterlilikBalonu>;

// Eşikler Sistem Ayarları'ndandır; boş eşik "değerlendirilmez" demektir.
export const kmYeterlilikEsikleri = z.object({ ppkEnAz: z.number().nullable(), enAzOlcum: z.number().int().nullable() });
export type KmYeterlilikEsikleri = z.output<typeof kmYeterlilikEsikleri>;

export const kmYeterlilikCevabi = z.object({ balonlar: z.array(kmYeterlilikBalonu), esikler: kmYeterlilikEsikleri });
export type KmYeterlilikCevabi = z.output<typeof kmYeterlilikCevabi>;
