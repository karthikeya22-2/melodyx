package com.spotube.soundwave;

import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.tasks.Task;

@CapacitorPlugin(name = "MelodyxGoogleAuth")
public class MelodyxGoogleAuthPlugin extends Plugin {
    private static final String TAG = "MelodyxGoogleAuth";
    private String lastServerClientId = "";

    private GoogleSignInClient buildClient(String serverClientId) {
        GoogleSignInOptions.Builder builder = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestEmail()
                .requestProfile();
        if (serverClientId != null && !serverClientId.trim().isEmpty()) {
            builder.requestIdToken(serverClientId.trim());
        }
        return GoogleSignIn.getClient(getActivity(), builder.build());
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String defaultClientId = "";
        try {
            int resId = getContext().getResources().getIdentifier("default_web_client_id", "string", getContext().getPackageName());
            if (resId != 0) {
                defaultClientId = getContext().getString(resId);
            }
        } catch (Exception ignored) {
        }

        String serverClientId = call.getString("serverClientId", defaultClientId);
        if (serverClientId == null || serverClientId.trim().isEmpty()) {
            serverClientId = defaultClientId;
        }
        lastServerClientId = serverClientId;

        final GoogleSignInClient client = buildClient(serverClientId);
        final boolean forceChooser = call.getBoolean("forceAccountPicker", true);

        if (forceChooser) {
            // Clear cached Play Services selection so the native Google account chooser opens cleanly
            client.signOut().addOnCompleteListener(getActivity(), task -> {
                Intent signInIntent = client.getSignInIntent();
                startActivityForResult(call, signInIntent, "handleGoogleSignInResult");
            });
        } else {
            Intent signInIntent = client.getSignInIntent();
            startActivityForResult(call, signInIntent, "handleGoogleSignInResult");
        }
    }

    @ActivityCallback
    private void handleGoogleSignInResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_CANCELED && data == null) {
            call.reject("Google Sign-In was cancelled.", "CANCELLED");
            return;
        }

        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(data);
        try {
            GoogleSignInAccount account = task.getResult(ApiException.class);
            if (account == null || account.getEmail() == null) {
                call.reject("No Google account information returned.", "NO_ACCOUNT");
                return;
            }

            JSObject ret = new JSObject();
            ret.put("id", account.getId() != null ? account.getId() : "");
            ret.put("email", account.getEmail());
            ret.put("displayName", account.getDisplayName() != null ? account.getDisplayName() : account.getEmail().split("@")[0]);
            ret.put("avatarUrl", account.getPhotoUrl() != null ? account.getPhotoUrl().toString() : "");
            ret.put("idToken", account.getIdToken() != null ? account.getIdToken() : "");
            ret.put("authType", "google_play_services");
            call.resolve(ret);
        } catch (ApiException e) {
            int code = e.getStatusCode();
            Log.w(TAG, "GoogleSignIn ApiException statusCode=" + code + " msg=" + e.getMessage());

            if (code == CommonStatusCodes.CANCELED || code == 12501) {
                call.reject("Google Sign-In was cancelled.", "CANCELLED");
                return;
            }

            // If Play Services OAuth client/SHA-1 check rejects (status 10 = DEVELOPER_ERROR or 12500 = SIGN_IN_FAILED),
            // launch the built-in Android OS Google Account Picker so users can still pick a verified device Google account.
            if (code == CommonStatusCodes.DEVELOPER_ERROR || code == 12500 || code == CommonStatusCodes.INTERNAL_ERROR) {
                launchAndroidAccountPicker(call);
                return;
            }

            call.reject("Google Sign-In failed (code " + code + ").", "GMS_ERROR_" + code);
        }
    }

    private void launchAndroidAccountPicker(PluginCall call) {
        try {
            Intent intent = AccountManager.newChooseAccountIntent(
                    null,
                    null,
                    new String[]{"com.google"},
                    null,
                    null,
                    null,
                    null
            );
            startActivityForResult(call, intent, "handleAccountPickerResult");
        } catch (Exception ex) {
            Log.e(TAG, "Account picker launch failed", ex);
            call.reject("Unable to open device Google account picker.", "PICKER_FAILED");
        }
    }

    @ActivityCallback
    private void handleAccountPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("Google Sign-In was cancelled.", "CANCELLED");
            return;
        }
        String accountName = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        if (accountName == null || accountName.trim().isEmpty()) {
            call.reject("No Google account selected.", "NO_ACCOUNT");
            return;
        }
        String email = accountName.trim().toLowerCase();
        String fallbackName = email.contains("@") ? email.substring(0, email.indexOf('@')) : email;

        JSObject ret = new JSObject();
        ret.put("id", "");
        ret.put("email", email);
        ret.put("displayName", fallbackName);
        ret.put("avatarUrl", "");
        ret.put("idToken", "");
        ret.put("authType", "android_account_picker");
        call.resolve(ret);
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        try {
            GoogleSignInClient client = buildClient(lastServerClientId);
            client.signOut().addOnCompleteListener(getActivity(), task -> call.resolve());
        } catch (Exception e) {
            call.resolve();
        }
    }
}

