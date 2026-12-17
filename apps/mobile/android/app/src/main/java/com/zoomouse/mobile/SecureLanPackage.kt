package com.zoomouse.mobile

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

/** Register the native LAN bridge with React Native's lazy package API. */
class SecureLanPackage : BaseReactPackage() {
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = listOf(LiveViewportManager())
    override fun getModule(
        name: String,
        reactContext: ReactApplicationContext,
    ): NativeModule? = when (name) {
        SecureLanModule.NAME -> SecureLanModule(reactContext)
        ZoomouseBillingModule.NAME -> ZoomouseBillingModule(reactContext)
        else -> null
    }

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
        mapOf(
            SecureLanModule.NAME to ReactModuleInfo(
                name = SecureLanModule.NAME,
                className = SecureLanModule::class.java.name,
                canOverrideExistingModule = false,
                needsEagerInit = false,
                isCxxModule = false,
                isTurboModule = false,
            ),
            ZoomouseBillingModule.NAME to ReactModuleInfo(
                name = ZoomouseBillingModule.NAME,
                className = ZoomouseBillingModule::class.java.name,
                canOverrideExistingModule = false,
                needsEagerInit = false,
                isCxxModule = false,
                isTurboModule = false,
            ),
        )
    }
}
