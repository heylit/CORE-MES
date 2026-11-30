// parola-degistir başkasının parolasıdır; kişinin kendi parolası işlem istemez.
// raci-yaz sorumluluk matrisini (RACI) düzenler; matris bilgi amaçlıdır, yetki vermez (3974 b).
// oturum-kapat başkasının bütün oturumlarıdır; kişinin kendi oturumları işlem istemez.
export const KISILER_ISLEMLERI = ['kisiler.oku', 'kisiler.yaz', 'kisiler.rol-yonet', 'kisiler.parola-degistir', 'kisiler.oturum-kapat', 'kisiler.raci-yaz'] as const;
