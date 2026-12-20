// Platzhalter für die Einrichtung über den Deploy-Button. Der erste Build ersetzt ihn durch SendSeal.
export default {
  fetch() {
    return new Response("SendSeal wird eingerichtet. Bitte in ein paar Minuten erneut versuchen.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "120" },
    });
  },
};
