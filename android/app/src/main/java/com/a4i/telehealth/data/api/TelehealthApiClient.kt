package com.a4i.telehealth.data.api

import com.a4i.telehealth.BuildConfig
import com.a4i.telehealth.data.model.AgentChatRequest
import com.a4i.telehealth.data.model.AgentChatResponse
import com.a4i.telehealth.data.model.AllocationPlanResponse
import com.a4i.telehealth.data.model.AllocationRequest
import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.data.model.StatesConfigResponse
import com.a4i.telehealth.domain.BudgetAllocator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.Cache
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

class TelehealthApiClient(
    private val baseUrl: String = BuildConfig.API_BASE_URL.trimEnd('/'),
    cacheDir: File? = null,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .apply {
            if (cacheDir != null) {
                cache(Cache(File(cacheDir, "telehealth_http_cache"), 32L * 1024L * 1024L))
            }
        }
        .build()

    suspend fun fetchStates(): StatesConfigResponse = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/states?platform=android")
            .header("X-Client-Platform", "android")
            .get()
            .build()
        execute(req) { body -> json.decodeFromString<StatesConfigResponse>(body) }
    }

    suspend fun fetchStateOverview(
        stateCode: String,
        includeGeometry: Boolean = true,
        simplifyGeometry: Boolean = true,
    ): StateOverviewResponse = withContext(Dispatchers.IO) {
        val code = stateCode.uppercase()
        val query = when {
            !includeGeometry -> "?includeGeometry=0"
            simplifyGeometry -> "?simplify=1"
            else -> ""
        }
        val req = Request.Builder()
            .url("$baseUrl/api/states/$code/data$query")
            .header("X-Client-Platform", "android")
            .get()
            .build()
        execute(req) { body -> json.decodeFromString<StateOverviewResponse>(body) }
    }

    /**
     * Calls `POST /api/v1/states/:code/allocate` when supported by the deployed Cloud Run revision,
     * falling back to an identical deterministic local allocation when running against an older revision.
     */
    suspend fun allocateBudget(
        stateCode: String,
        budgetUsd: Double,
        ruralOnly: Boolean,
        fallbackData: StateOverviewResponse,
    ): AllocationPlanResponse = withContext(Dispatchers.IO) {
        try {
            val payload = json.encodeToString(
                AllocationRequest.serializer(),
                AllocationRequest(budgetUsd = budgetUsd, ruralOnly = ruralOnly),
            )
            val req = Request.Builder()
                .url("$baseUrl/api/v1/states/${stateCode.uppercase()}/allocate")
                .header("X-Client-Platform", "android")
                .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            execute(req) { body -> json.decodeFromString<AllocationPlanResponse>(body) }
        } catch (_: Exception) {
            BudgetAllocator.allocate(fallbackData, budgetUsd, ruralOnly)
        }
    }

    /**
     * Calls `POST /api/v1/chat` (ADK + Budget/Equity MCP agent when configured, else BigQuery grounded engine).
     */
    suspend fun askEquityAgent(
        prompt: String,
        stateCode: String,
        budgetUsd: Double,
        ruralOnly: Boolean,
        selectedGeoid: String? = null,
    ): AgentChatResponse = withContext(Dispatchers.IO) {
        val payload = json.encodeToString(
            AgentChatRequest.serializer(),
            AgentChatRequest(
                prompt = prompt,
                stateCode = stateCode.uppercase(),
                budgetUsd = budgetUsd,
                ruralOnly = ruralOnly,
                selectedGeoid = selectedGeoid,
            ),
        )
        val req = Request.Builder()
            .url("$baseUrl/api/v1/chat")
            .header("X-Client-Platform", "android")
            .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        execute(req) { body -> json.decodeFromString<AgentChatResponse>(body) }
    }

    private fun <T> execute(request: Request, parser: (String) -> T): T {
        client.newCall(request).execute().use { response ->
            val bodyStr = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw IOException("HTTP ${response.code}: ${bodyStr.ifBlank { response.message }}")
            }
            return parser(bodyStr)
        }
    }
}
