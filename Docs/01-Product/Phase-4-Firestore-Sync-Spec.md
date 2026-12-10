# Phase 4 Product Spec — Firebase Config & Firestore Cross-Device Sync

- **Status**: Approved for Build
- **Firebase Project**: `dadwork` (`dadwork.firebaseapp.com`)
- **Live URL**: `https://joshaz-code.github.io/DadWork/`

---

## 1. Goals

1. **Zero-Setup Public Experience**: Bake the public Firebase Web App config into `firebase-config.js` (loaded by `index.html`) and remove the temporary Firebase Config card from Parent Settings so every new parent connects automatically.
2. **Cross-Device Parent Auth**: Parent Sign Up & Sign In authenticate live against Firebase Auth (`dadwork`) with automatic token refresh / session handling.
3. **Cross-Device Family Pairing & Unit Sync**:
   - When a Parent creates a family account (`DAD-XXXX`) and uploads/saves homework units, those units sync to Cloud Firestore (`families/{familyCode}/units/{unitId}`).
   - When a Student signs in from another device using `Family Code` + `Profile` + `4-digit PIN`, DadWork fetches the family's pairing record and that student's assigned units from Firestore, and syncs quiz attempts back to Firestore so the Parent sees them on their Dashboard!
4. **Offline-Resilient Fallback**: Keep `localStorage` as a fast local cache so offline/test mode still works seamlessly.
5. **Production Firestore Security Rules**: Provide a `firestore.rules` file ready to paste into Firebase Console → Firestore → Rules.
