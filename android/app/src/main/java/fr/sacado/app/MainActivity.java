package fr.sacado.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Fiches en PDF (fenêtre d'impression d'Android).
        registerPlugin(PrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
