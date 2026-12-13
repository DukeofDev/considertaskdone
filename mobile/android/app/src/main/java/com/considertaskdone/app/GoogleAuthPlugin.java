package com.considertaskdone.app;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;

// Jeton Google par l'API native d'autorisation : aucune redirection, aucun secret dans l'appli.
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall pending;

    @Override
    public void load() {
        consent = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Arrays.asList(
                new Scope("email"),
                new Scope("profile"),
                new Scope("https://www.googleapis.com/auth/drive.file")))
            .build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    done(call, result);
                    return;
                }
                pending = call;
                consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }

    private void onConsent(ActivityResult activityResult) {
        PluginCall call = pending;
        pending = null;
        if (call == null) return;
        // Même en cas d'annulation, Google joint souvent la vraie cause au résultat.
        String cancelled = getContext().getString(R.string.sign_in_cancelled, activityResult.getResultCode());
        if (activityResult.getData() == null) {
            call.reject(getContext().getString(R.string.sign_in_no_detail, cancelled));
            return;
        }
        try {
            done(call, Identity.getAuthorizationClient(getActivity())
                .getAuthorizationResultFromIntent(activityResult.getData()));
        } catch (ApiException e) {
            call.reject(getContext().getString(R.string.sign_in_status, cancelled, e.getStatusCode(), e.getMessage()));
        }
    }

    private void done(PluginCall call, AuthorizationResult result) {
        JSObject out = new JSObject();
        out.put("token", result.getAccessToken());
        call.resolve(out);
    }
}
