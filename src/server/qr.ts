import "server-only";
import QRCode from "qrcode";

/** QR code en SVG (affichage et impression nets à toute taille). */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0c2433", light: "#ffffff" } });
}
