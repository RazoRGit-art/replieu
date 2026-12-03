# Petit serveur local pour RepLieu : comme `python -m http.server`, mais interdit au navigateur
# de garder d'anciennes versions des fichiers (sinon une mise à jour de l'appli peut ne pas s'afficher).
# Écoute uniquement sur l'ordinateur (127.0.0.1 et ::1) : « localhost » marche en IPv4 comme en IPv6.
import http.server, os, socket, sys, threading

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
# « --reseau » (lancer-telephone.bat) : ouvre aussi l'appli aux appareils du même Wi-Fi (ton téléphone).
reseau = '--reseau' in sys.argv
if reseau:
    u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    u.connect(('192.168.0.1', 1))  # aucun paquet envoyé : sert juste à trouver l'adresse du PC sur le Wi-Fi
    print(f'Sur ton téléphone (même Wi-Fi), ouvre : http://{u.getsockname()[0]}:8765')
print('RepLieu : http://localhost:8765  (ferme cette fenêtre pour arrêter)')
http.server.ThreadingHTTPServer(('0.0.0.0' if reseau else '127.0.0.1', 8765), NoCache).serve_forever()
