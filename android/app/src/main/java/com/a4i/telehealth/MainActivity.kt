package com.a4i.telehealth

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.viewmodel.compose.viewModel
import com.a4i.telehealth.ui.TelehealthViewModel
import com.a4i.telehealth.ui.screens.TelehealthApp
import com.a4i.telehealth.ui.theme.TelehealthEquityTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            TelehealthEquityTheme {
                val vm: TelehealthViewModel = viewModel()
                TelehealthApp(viewModel = vm)
            }
        }
    }
}
