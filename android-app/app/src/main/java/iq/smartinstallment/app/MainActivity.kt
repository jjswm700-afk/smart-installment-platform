package iq.smartinstallment.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var splashOverlay: LinearLayout
    private lateinit var serverSetupOverlay: ScrollView
    private lateinit var etServerUrl: EditText
    private lateinit var tvConnectionStatus: TextView
    private lateinit var btnConnectServer: Button
    private lateinit var btnCloseSetup: Button
    private var splashDismissed = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var cameraPhotoUri: Uri? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingFileChooserParams: WebChromeClient.FileChooserParams? = null

    private val prefs by lazy { getSharedPreferences("smart_installment_prefs", Context.MODE_PRIVATE) }

    private val filePickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            var results: Array<Uri>? = null
            if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                if (data?.clipData != null) {
                    val count = data.clipData!!.itemCount
                    results = Array(count) { idx -> data.clipData!!.getItemAt(idx).uri }
                } else if (data?.data != null) {
                    results = arrayOf(data.data!!)
                } else if (cameraPhotoUri != null) {
                    results = arrayOf(cameraPhotoUri!!)
                }
            }
            callback.onReceiveValue(results)
            filePathCallback = null
            cameraPhotoUri = null
        }

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            pendingWebPermissionRequest?.let { req ->
                if (granted) req.grant(req.resources) else req.deny()
                pendingWebPermissionRequest = null
            }
            pendingFileChooserParams?.let { params ->
                openFileAndCameraChooser(params, includeCamera = granted)
                pendingFileChooserParams = null
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        progressBar = findViewById(R.id.progressBar)
        splashOverlay = findViewById(R.id.splashOverlay)
        serverSetupOverlay = findViewById(R.id.serverSetupOverlay)
        etServerUrl = findViewById(R.id.etServerUrl)
        tvConnectionStatus = findViewById(R.id.tvConnectionStatus)
        btnConnectServer = findViewById(R.id.btnConnectServer)
        btnCloseSetup = findViewById(R.id.btnCloseSetup)

        findViewById<Button>(R.id.btnRefresh).setOnClickListener { webView.reload() }
        findViewById<Button>(R.id.btnServerSettings).setOnClickListener { showServerSetup(allowClose = true) }
        findViewById<Button>(R.id.btnPresetCloud).setOnClickListener {
            etServerUrl.setText("https://smart-installment-app-production.up.railway.app")
        }
        findViewById<Button>(R.id.btnPresetDocker).setOnClickListener { etServerUrl.setText("http://10.0.2.2:3080") }
        findViewById<Button>(R.id.btnPresetDev).setOnClickListener { etServerUrl.setText("http://10.0.2.2:5173") }
        btnCloseSetup.setOnClickListener { serverSetupOverlay.visibility = View.GONE }
        btnConnectServer.setOnClickListener { testAndConnectServer() }

        configureWebView()

        swipeRefresh.setColorSchemeResources(R.color.gold_500, R.color.navy_950)
        swipeRefresh.setOnRefreshListener { webView.reload() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (serverSetupOverlay.visibility == View.VISIBLE && btnCloseSetup.visibility == View.VISIBLE) {
                    serverSetupOverlay.visibility = View.GONE
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        val defaultCloudUrl = "https://smart-installment-app-production.up.railway.app"
        val savedUrl = prefs.getString("server_url", null)
        val initialBaseUrl = normalizeBaseUrl(if (savedUrl.isNullOrBlank()) defaultCloudUrl else savedUrl)
        etServerUrl.setText(initialBaseUrl)
        splashOverlay.postDelayed({ hideSplash() }, 3500)
        loadPlatformUrl(buildEntryUrl(initialBaseUrl))
    }

    private fun hideSplash() {
        if (splashDismissed) return
        splashDismissed = true
        splashOverlay.animate()
            .alpha(0f)
            .setDuration(250)
            .withEndAction { splashOverlay.visibility = View.GONE }
            .start()
    }

    private fun buildEntryUrl(baseUrl: String): String {
        return "${normalizeBaseUrl(baseUrl)}${BuildConfig.ENTRY_PATH}"
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val url = uri.toString()
                if (url.startsWith("whatsapp://") ||
                    url.startsWith("https://wa.me/") ||
                    url.startsWith("https://api.whatsapp.com/") ||
                    url.startsWith("tel:") ||
                    url.startsWith("mailto:")
                ) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                        Toast.makeText(this@MainActivity, "التطبيق المطلوب غير مثبت على الجهاز", Toast.LENGTH_SHORT).show()
                    }
                    return true
                }
                val path = uri.path ?: ""
                if (BuildConfig.APP_EDITION == "user" && path.startsWith("/staff")) {
                    Toast.makeText(this@MainActivity, "هذا الإصدار مخصص للمستخدمين فقط", Toast.LENGTH_SHORT).show()
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                swipeRefresh.isRefreshing = false
                progressBar.visibility = View.GONE
                hideSplash()
                CookieManager.getInstance().flush()
                injectAndroidJsBridges()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    swipeRefresh.isRefreshing = false
                    progressBar.visibility = View.GONE
                    hideSplash()
                    val desc = error?.description?.toString() ?: "تعذر الوصول إلى الخادم"
                    showServerSetup(
                        allowClose = true,
                        statusError = "تعذر الاتصال بالسيرفر ($desc). تأكد من تشغيل السيرفر وصحة الرابط."
                    )
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                request ?: return
                runOnUiThread {
                    val hasCam = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasCam) {
                        request.grant(request.resources)
                    } else {
                        pendingWebPermissionRequest = request
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val params = fileChooserParams ?: return false
                val wantsImage = params.acceptTypes.any { it.contains("image") || it.isBlank() }
                if (wantsImage && ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    pendingFileChooserParams = params
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    openFileAndCameraChooser(params, includeCamera = wantsImage)
                }
                return true
            }
        }

        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.startsWith("blob:")) {
                val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val safeName = filename.replace("\"", "").ifBlank { "download-${System.currentTimeMillis()}" }
                webView.evaluateJavascript(
                    """
                    (async function() {
                      try {
                        const r = await fetch('$url');
                        const b = await r.blob();
                        const rd = new FileReader();
                        rd.onloadend = function() {
                          const b64 = rd.result.split(',')[1];
                          AndroidBridge.saveDownloadedFile('$safeName', b.type || '$mimeType', b64);
                        };
                        rd.readAsDataURL(b);
                      } catch (e) { console.error(e); }
                    })();
                    """.trimIndent(),
                    null
                )
            } else {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                    Toast.makeText(this, "تعذر فتح رابط التحميل", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun openFileAndCameraChooser(
        params: WebChromeClient.FileChooserParams,
        includeCamera: Boolean
    ) {
        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            val accepts = params.acceptTypes.filter { it.isNotBlank() }
            type = if (accepts.size == 1 && !accepts[0].startsWith(".")) accepts[0] else "*/*"
        }

        val chooser = Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, contentIntent)
            putExtra(Intent.EXTRA_TITLE, "اختر ملفاً أو التقط صورة بالكاميرا")
        }

        if (includeCamera) {
            try {
                val photoFile = File.createTempFile("capture_", ".jpg", cacheDir)
                val photoUri = FileProvider.getUriForFile(
                    this,
                    "${packageName}.fileprovider",
                    photoFile
                )
                cameraPhotoUri = photoUri
                val camIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                }
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camIntent))
            } catch (_: Exception) {
                cameraPhotoUri = null
            }
        }

        filePickerLauncher.launch(chooser)
    }

    private fun injectAndroidJsBridges() {
        webView.evaluateJavascript(
            """
            (function() {
              if (!window.__sipAndroidPatched) {
                window.__sipAndroidPatched = true;
                window.print = function() {
                  AndroidBridge.printCurrentPage();
                };
              }
            })();
            """.trimIndent(),
            null
        )
    }

    private fun showServerSetup(allowClose: Boolean, statusError: String? = null) {
        serverSetupOverlay.visibility = View.VISIBLE
        btnCloseSetup.visibility = if (allowClose) View.VISIBLE else View.GONE
        if (statusError != null) {
            tvConnectionStatus.visibility = View.VISIBLE
            tvConnectionStatus.text = statusError
        } else {
            tvConnectionStatus.visibility = View.GONE
        }
    }

    private fun normalizeBaseUrl(raw: String): String {
        var u = raw.trim().trimEnd('/')
        if (u.endsWith("/staff")) {
            u = u.removeSuffix("/staff").trimEnd('/')
        }
        if (!u.startsWith("http://") && !u.startsWith("https://")) {
            u = "http://$u"
        }
        return u
    }

    private fun testAndConnectServer() {
        val baseUrl = normalizeBaseUrl(etServerUrl.text.toString())
        if (baseUrl.length < 10) {
            tvConnectionStatus.visibility = View.VISIBLE
            tvConnectionStatus.text = "يرجى إدخال رابط سيرفر صحيح"
            return
        }

        btnConnectServer.isEnabled = false
        btnConnectServer.text = "جاري فحص الاتصال بالسيرفر..."
        tvConnectionStatus.visibility = View.GONE

        Thread {
            var reachable = false
            var errMsg = ""
            try {
                val conn = (URL("$baseUrl/api/health").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    requestMethod = "GET"
                }
                val code = conn.responseCode
                reachable = code in 200..299
                if (!reachable) errMsg = "رمز الاستجابة HTTP $code"
                conn.disconnect()
            } catch (e: Exception) {
                errMsg = e.localizedMessage ?: "تعذر الوصول إلى السيرفر"
            }

            runOnUiThread {
                btnConnectServer.isEnabled = true
                btnConnectServer.text = "فحص الاتصال والدخول للمنصة"
                if (reachable) {
                    prefs.edit().putString("server_url", baseUrl).apply()
                    serverSetupOverlay.visibility = View.GONE
                    loadPlatformUrl(buildEntryUrl(baseUrl))
                } else {
                    tvConnectionStatus.visibility = View.VISIBLE
                    tvConnectionStatus.text = "فشل الاتصال بـ $baseUrl ($errMsg). تأكد من تشغيل السيرفر وفتح المنفذ."
                }
            }
        }.start()
    }

    private fun loadPlatformUrl(url: String) {
        progressBar.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun printCurrentPage() {
            runOnUiThread {
                val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
                val appTitle = getString(R.string.app_name)
                val adapter = webView.createPrintDocumentAdapter("تقرير_محفظة_الأقساط")
                printManager.print(
                    "تقرير $appTitle",
                    adapter,
                    PrintAttributes.Builder().build()
                )
            }
        }

        @JavascriptInterface
        fun saveDownloadedFile(filename: String, mimeType: String, base64Data: String) {
            try {
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                val safeMime = mimeType.ifBlank { "application/octet-stream" }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, filename)
                        put(MediaStore.Downloads.MIME_TYPE, safeMime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (uri != null) {
                        contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    dir.mkdirs()
                    FileOutputStream(File(dir, filename)).use { it.write(bytes) }
                }

                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "تم حفظ الملف في التنزيلات: $filename",
                        Toast.LENGTH_LONG
                    ).show()
                }
            } catch (_: Exception) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "تعذر حفظ الملف", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }
}
