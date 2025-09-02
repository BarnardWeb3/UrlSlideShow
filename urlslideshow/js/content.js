// 查找并点击“全屏”元素的函数
function findAndClickFullscreen() {
    const spanElement = Array.from(document.getElementsByTagName('span')).find(span => span.textContent.trim() === '全屏');
    if (spanElement) {
        const parentElement = spanElement.parentElement;
        if (parentElement) {
            parentElement.click();
            console.log('已模拟点击父元素');
            return true; // 表示找到并点击
        } else {
            console.log('未找到父元素');
            return false;
        }
    }
    return false;
}

// 使用 MutationObserver 监听 DOM 变化
function observeDOM() {
    const observer = new MutationObserver((mutations, obs) => {
        if (findAndClickFullscreen()) {
            // 如果找到并点击，停止观察
            obs.disconnect();
            console.log('停止监听 DOM 变化');
        }
    });

    // 监听整个文档的子树变化
    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
    console.log('开始监听 DOM 变化');
}

// 立即尝试查找一次
if (!findAndClickFullscreen()) {
    // 如果未找到，启动 MutationObserver
    observeDOM();
}
