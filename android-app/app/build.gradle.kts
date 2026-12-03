plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "iq.smartinstallment.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.platform.electronic.user"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "2.0.0"
    }

    buildFeatures {
        buildConfig = true
    }

    flavorDimensions += "edition"
    productFlavors {
        create("user") {
            dimension = "edition"
            applicationId = "com.platform.electronic.user"
            resValue("string", "app_name", "المنصة الإلكترونية")
            resValue("string", "setup_description", "أدخل رابط سيرفر المنصة الإلكترونية للوصول إلى الكتالوج ومحفظة الأقساط.")
            resValue("string", "splash_subtitle", "نسخة المستفيدين — الشراء والتقسيط الإلكتروني")
            buildConfigField("String", "APP_EDITION", "\"user\"")
            buildConfigField("String", "ENTRY_PATH", "\"\"")
        }
        create("staff") {
            dimension = "edition"
            applicationId = "com.platform.electronic.staff"
            resValue("string", "app_name", "المنصة الإلكترونية - إدارة")
            resValue("string", "setup_description", "أدخل رابط سيرفر المنصة الإلكترونية للدخول إلى بوابة الإدارة والموظفين المخوّلين.")
            resValue("string", "splash_subtitle", "إصدار الإدارة والموظفين المخوّلين")
            buildConfigField("String", "APP_EDITION", "\"staff\"")
            buildConfigField("String", "ENTRY_PATH", "\"/staff\"")
        }
    }

    signingConfigs {
        create("release") {
            val keystoreFile = file("../release-keystore.jks")
            if (keystoreFile.exists()) {
                storeFile = keystoreFile
                storePassword = System.getenv("KEYSTORE_PASSWORD") ?: "SmartInstallment2026!"
                keyAlias = System.getenv("KEY_ALIAS") ?: "smart_installment_key"
                keyPassword = System.getenv("KEY_PASSWORD") ?: "SmartInstallment2026!"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            val ks = file("../release-keystore.jks")
            if (ks.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
}
