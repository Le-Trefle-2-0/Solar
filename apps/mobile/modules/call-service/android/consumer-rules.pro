# Calls (react-native-webrtc): its WebRTC library refers to video decoders it does not ship
# (org.webrtc.Dav1dDecoder…). Solar only uses audio, but R8 stops the release build on the missing
# classes: keep WebRTC whole, and do not fail on what it refers to without shipping.
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
