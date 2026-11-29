package fr.sacado.app;

import android.content.Context;
import android.graphics.Color;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Fiche de révision → PDF A4 : ouvre la fenêtre d'impression d'Android sur la page affichée
 * (styles d'impression de Sacado), avec « Enregistrer au format PDF ».
 */
@CapacitorPlugin(name = "SacadoPrint")
public class PrintPlugin extends Plugin {

    /** Le fond de la WebView a été mis en blanc pour l'impression : à remettre au retour dans l'appli. */
    private boolean restoreBackground = false;

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Fiche Sacado");
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                WebView webView = getBridge().getWebView();
                // La fenêtre d'impression passe devant l'appli : la page doit rester prioritaire pour
                // qu'Android ne la ferme pas pendant qu'il prépare le PDF.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
                // Les marges de la feuille prennent la couleur de fond de la WebView (sombre) : blanc le temps de l'impression.
                webView.setBackgroundColor(Color.WHITE);
                restoreBackground = true;
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(name);
                PrintAttributes attributes = new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build();
                manager.print(name, adapter, attributes);
                call.resolve();
            } catch (Exception e) {
                call.reject("Impression impossible : " + e.getMessage());
            }
        });
    }

    @Override
    protected void handleOnResume() {
        if (!restoreBackground) return;
        restoreBackground = false;
        String color = getBridge().getConfig().getBackgroundColor();
        if (color == null) return;
        try {
            getBridge().getWebView().setBackgroundColor(Color.parseColor(color));
        } catch (IllegalArgumentException ignored) {
            // Couleur illisible dans la configuration : on garde le blanc.
        }
    }
}
