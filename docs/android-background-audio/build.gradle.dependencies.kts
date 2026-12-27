// Add to dependencies { ... } in android/app/build.gradle.kts
dependencies {
    val media3Version = "1.4.1"
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-session:$media3Version")
    implementation("androidx.media3:media3-common:$media3Version")
    implementation("com.google.guava:guava:33.2.1-android")
}
