import { esanliKararDenemesi } from './rework-karar-kapanis-ortak.test.ts';

for (const lotlu of [true, false]) esanliKararDenemesi(`stok_karar_kapanis_es_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);
