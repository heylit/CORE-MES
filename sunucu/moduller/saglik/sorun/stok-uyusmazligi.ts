import type { Db } from '#cekirdek/db.ts';

// Stok sağlığın üstündedir (ADR 0006): sağlık yalnız bu kaydı tanır, bağı `kablolama.ts` kurar. Dönen değerler pakete girmeden süzülür.
export interface StokUyusmazligi {
  an: string;
  toplam: number;
  farklar: readonly {
    // Aynı malzemenin satırları aynı sırayı taşır; malzemenin kendi numarası değildir.
    kalem: number; lotlu: boolean; statulu: boolean; kaliteDurumu: string; bakiye: string; defter: string; hareketSayisi: number;
    // Miktar işaretlidir: çıkış eksi.
    hareketler: readonly { tur: string; miktar: string; an: string }[];
  }[];
}

type DokumOkuyucu = (db: Db) => Promise<StokUyusmazligi | null>;
type SayiOkuyucu = (db: Db) => Promise<number>;
let dokumOkuyucu: DokumOkuyucu | null = null;
let sayiOkuyucu: SayiOkuyucu | null = null;
export const stokUyusmazligiOkuyucusuKaydet = (o: DokumOkuyucu): void => { dokumOkuyucu = o; };
export const stokUyusmazligiSayisiOkuyucusuKaydet = (o: SayiOkuyucu): void => { sayiOkuyucu = o; };
export const stokUyusmazligi = async (db: Db): Promise<StokUyusmazligi | null> => (dokumOkuyucu === null ? null : dokumOkuyucu(db));
export const stokUyusmazligiSayisi = async (db: Db): Promise<number | null> => (sayiOkuyucu === null ? null : sayiOkuyucu(db));
