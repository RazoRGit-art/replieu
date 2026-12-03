# Petit serveur local pour RepLieu : comme `python -m http.server`, mais interdit au navigateur
# de garder d'anciennes versions des fichiers (sinon une mise à jour de l'appli peut ne pas s'afficher).
# Écoute uniquement sur l'ordinateur (127.0.0.1 et ::1) : « localhost » marche en IPv4 comme en IPv6.
import http.server, os, socket, threading

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

class V6(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6

os.chdir(os.path.dirname(os.path.abspath(__file__)))
try:
    v6 = V6(('::1', 8765), NoCache)
    threading.Thread(target=v6.serve_forever, daemon=True).start()
except OSError:
    pass  # pas d'IPv6 sur cette machine : l'IPv4 suffit
print('RepLieu : http://localhost:8765  (ferme cette fenêtre pour arrêter)')
http.server.ThreadingHTTPServer(('127.0.0.1', 8765), NoCache).serve_forever()
