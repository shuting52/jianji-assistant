// 社区源码未包含 FFmpeg 软件解码桥的完整实现，此处提供 ABI 兼容的占位实现：
// 探测与解码均明确返回不可用，调用方会走既有的失败/回退路径，不影响其他 GPU 合成能力。
#include "software_video_bridge.h"

#include <cstring>

namespace {

void fill_error(char *code, size_t code_size, char *message, size_t message_size) {
    const char *code_text = "SOFTWARE_BRIDGE_UNAVAILABLE";
    const char *message_text = "software video bridge is not included in this build";
    std::strncpy(code, code_text, code_size - 1);
    code[code_size - 1] = '\0';
    std::strncpy(message, message_text, message_size - 1);
    message[message_size - 1] = '\0';
}

}  // namespace

extern "C" int editkin_software_runtime_probe(
    const wchar_t * /*runtime_root*/,
    uint32_t /*timeout_milliseconds*/,
    EditkinSoftwareRuntimeProbe *out_probe) {
    if (out_probe == nullptr) {
        return 1;
    }
    std::memset(out_probe, 0, sizeof(*out_probe));
    out_probe->abi_version = EDITKIN_SOFTWARE_VIDEO_ABI_VERSION;
    fill_error(out_probe->error_code, sizeof(out_probe->error_code),
               out_probe->error_message, sizeof(out_probe->error_message));
    return 1;
}

extern "C" int editkin_software_decode_frame(
    const wchar_t * /*runtime_root*/,
    const wchar_t * /*input_path*/,
    int64_t /*target_100ns*/,
    int64_t /*tolerance_100ns*/,
    uint32_t /*timeout_milliseconds*/,
    EditkinSoftwareFrame *out_frame) {
    if (out_frame == nullptr) {
        return 1;
    }
    std::memset(out_frame, 0, sizeof(*out_frame));
    out_frame->abi_version = EDITKIN_SOFTWARE_VIDEO_ABI_VERSION;
    fill_error(out_frame->error_code, sizeof(out_frame->error_code),
               out_frame->error_message, sizeof(out_frame->error_message));
    return 1;
}

extern "C" void editkin_software_frame_free(EditkinSoftwareFrame *frame) {
    if (frame == nullptr) {
        return;
    }
    frame->data = nullptr;
    frame->data_size = 0;
}
