// Dashboardet har flyttet fra dashboard.kløver.com (dashboard.xn--klver-wua.com) til dashboard.kloverdata.no.
// Den gamle adressen sendes videre med samme sti og søk. Delen etter # tar nettleseren med selv, så
// dashboard.kløver.com/#/selskap/923609016 havner på samme selskap. 308 beholder metoden også for kall som endrer noe.
const GAMMEL = 'dashboard.xn--klver-wua.com';
const NY = 'dashboard.kloverdata.no';

export const onRequest = ({ request, next }) => {
  const url = new URL(request.url);
  if (url.hostname !== GAMMEL) return next();
  url.hostname = NY;
  return Response.redirect(url.href, 308);
};
