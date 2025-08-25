var icons = {
    stopped: {
        16: "icons/slideshow-16.png",
        24: "icons/slideshow-24.png",
        32: "icons/slideshow-32.png"
    },
    running: {
        16: "icons/slideshow-running-16.png",
        24: "icons/slideshow-running-24.png",
        32: "icons/slideshow-running-32.png"
    }
};

// Cache for ImageData variants of icons prepared in the service worker
var iconImageDataCache = { stopped: {}, running: {} };

async function loadIconAsImageData(path, size) {
    try {
        var url = chrome.runtime.getURL(path);
        var response = await fetch(url);
        if (!response.ok) throw new Error("HTTP " + response.status);
        var blob = await response.blob();
        var bitmap = await createImageBitmap(blob, { resizeWidth: size, resizeHeight: size });
        var canvas = new OffscreenCanvas(size, size);
        var ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(bitmap, 0, 0, size, size);
        var imageData = ctx.getImageData(0, 0, size, size);
        return imageData;
    } catch (e) {
        console.error("loadIconAsImageData failed for", path, size, e);
        throw e;
    }
}

async function prepareIcons() {
    try {
        for (var state of ["stopped", "running"]) {
            var mapping = icons[state];
            for (var size of Object.keys(mapping)) {
                var numericSize = parseInt(size, 10);
                iconImageDataCache[state][numericSize] = await loadIconAsImageData(mapping[size], numericSize);
            }
        }
        console.log("Icon imageData prepared");
    } catch (e) {
        console.warn("prepareIcons encountered an error; will fallback to path mode where needed", e);
    }
}

async function setActionIconByState(state) {
    var data = iconImageDataCache[state];
    if (data && Object.keys(data).length) {
        try {
            await chrome.action.setIcon({ imageData: data });
            return;
        } catch (e) {
            console.warn("setIcon imageData failed; fallback to path", e);
        }
    }
    await chrome.action.setIcon({ path: icons[state] });
}
// SlideShow class
function SlideShow(options) {
    var noFunc = function() {};
    this.slides = options.slides || [];
    this.defaultSleep = options.defaultSleep || 60;
    this.autostart = options.autostart || false;
    this.fullscreen = options.fullscreen || false;
    this.onstart = options.onstart || noFunc;
    this.onstop = options.onstop || noFunc;
    this.onSlideAdded = options.onSlideAdded || noFunc;
    this.onSlideRemoved = options.onSlideRemoved || noFunc;
}

SlideShow.prototype.setSlides = function(slides) {
    var that = this;
    this.slides.forEach(function(slide) { that.onSlideRemoved(slide, slide._meta); });
    this.slides = slides;
    this.slides.forEach(function(slide) { slide._meta = that.onSlideAdded(slide); });
};

SlideShow.prototype.getSlides = function() {
    return this.slides.map(function(slide) { return { url: slide.url, sleep: slide.sleep }; });
};

SlideShow.prototype.addSlide = function(slide) {
    this.slides.push(slide);
    slide._meta = this.onSlideAdded(slide);
};

SlideShow.prototype.findSlideByUrl = function(url) {
    return this.slides.find(function(slide) { return slide.url == url; });
};

SlideShow.prototype.removeSlideByUrl = function(url) {
    var slide = this.findSlideByUrl(url),
        i = this.slides.indexOf(slide);
    if (i >= 0) {
        this.slides.splice(i, 1);
        this.onSlideRemoved(slide, slide._meta);
    }
    return slide;
};

SlideShow.prototype.startStop = function() {
    if (!this.running) this.start();
    else this.stop();
};

SlideShow.prototype.start = function() {
    if (this.running) return;
    console.warn(this, "start()");
    this.running = true;
    this.nextSlidePlease(true);
    this.onstart && this.onstart(this);
};

SlideShow.prototype.stop = function() {
    this._scheduledHandle = this._scheduledHandle && clearTimeout(this._scheduledHandle) && undefined;
    if (!this.running) return;
    this.running = false;
    console.log("Stopping...");
    this._tabPromise && this._tabPromise.then(function(tab) {
        chrome.tabs.remove(tab.id, function() {
            var e = chrome.runtime.lastError;
        });
    });
    this._tabPromise = undefined;
    this.onstop && this.onstop(this);
};

SlideShow.prototype.nextSlidePlease = function(rotate) {
    var that = this;
    var slide = this.slides[++this.index] || this.slides[this.index=0];

    this._tabPromise = this._tabPromise || new Promise(function(resolve, reject) {
        chrome.tabs.create({ active: true }, function(tab) {
            if (that.fullscreen) {
                chrome.windows.update(tab.windowId, { state: "fullscreen" });
            }
            resolve(tab);
        });
    });

    this._tabPromise.then(function(tab) {
        console.log('Showing slide', slide);
        chrome.tabs.update(tab.id, { url: slide.url }, function(tab) {
            if (chrome.runtime.lastError) {
                console.error("Tab update failed: " + chrome.runtime.lastError.message);
                that.stop();
            }
        });
    });

    rotate && this._tabPromise.then(function() {
        var sleep = slide.sleep || that.defaultSleep;
        that._scheduledHandle = setTimeout(that.nextSlidePlease.bind(that, rotate), sleep * 1000);
    }, function fail() {
        that.stop();
    });
};

SlideShow.prototype.goto = function(index) {
    if (this.running) {
        this._scheduledHandle = this._scheduledHandle && clearTimeout(this._scheduledHandle) && undefined;
        this.index = index - 1;
        this.nextSlidePlease(true);
    }
};

SlideShow.prototype.gotoSlideByUrl = function(url) {
    var slide = this.findSlideByUrl(url);
    this.goto(this.slides.indexOf(slide));
};

// Initialize SlideShow
let show = null;

async function loadShow() {
    const data = await chrome.storage.local.get(['slides', 'defaultSleep', 'autostart', 'fullscreen']);
    show = new SlideShow({
        slides: data.slides || [],
        defaultSleep: parseInt(data.defaultSleep) || 60,
        autostart: !!data.autostart,
        fullscreen: !!data.fullscreen,
        onstart: function() {
            console.log("Attempting to set running icon:", icons.running);
            setActionIconByState("running").catch(function(e) {
                console.error("Failed to set running icon via imageData and path fallback:", e);
            });
            chrome.contextMenus.update(startStopMenuItem, { title: "Stop slideshow" }, () => {
                if (chrome.runtime.lastError) {
                    console.error("Failed to update menu:", chrome.runtime.lastError.message);
                }
            });
        },
        onstop: function() {
            console.log("Attempting to set stopped icon:", icons.stopped);
            setActionIconByState("stopped").catch(function(e) {
                console.error("Failed to set stopped icon via imageData and path fallback:", e);
            });
            chrome.contextMenus.update(startStopMenuItem, { title: "Start slideshow" }, () => {
                if (chrome.runtime.lastError) {
                    console.error("Failed to update menu:", chrome.runtime.lastError.message);
                }
            });
        },
        onSlideAdded: function(slide) {
            console.log("new slide", slide);
            const menuId = `slide-${show.getSlides().length-1}`;
            chrome.contextMenus.create({
                id: menuId,
                type: "normal",
                title: slide.url,
                parentId: "gotoMenuItem",
                contexts: ["action"]
            }, () => {
                if (chrome.runtime.lastError) {
                    console.error(`Failed to create slide menu for ${slide.url}:`, chrome.runtime.lastError.message);
                }
            });
            return menuId;
        },
        onSlideRemoved: function(slide, data) {
            if (data) {
                chrome.contextMenus.remove(data, () => {
                    if (chrome.runtime.lastError) {
                        console.error("Failed to remove menu:", chrome.runtime.lastError.message);
                    }
                });
            }
            console.log("slide removed", slide);
        }
    });
    // Initialize slide menus
    show.getSlides().forEach(slide => {
        slide._meta = show.onSlideAdded(slide);
    });
}

async function saveShow(show) {
    console.info("saveShow()", show);
    await chrome.storage.local.set({
        slides: show.getSlides(),
        defaultSleep: show.defaultSleep,
        autostart: show.autostart || false,
        fullscreen: show.fullscreen || false
    });
}

// Initialize context menus
let startStopMenuItem, addUrlMenuItem, removeUrlMenuItem;

function initContextMenus() {
    chrome.contextMenus.removeAll(() => {
        if (chrome.runtime.lastError) {
            console.error("Failed to remove existing menus:", chrome.runtime.lastError.message);
        }

        startStopMenuItem = chrome.contextMenus.create({
            id: "startStopMenuItem",
            type: "normal",
            title: "Start Slideshow",
            contexts: ["action"]
        }, () => {
            if (chrome.runtime.lastError) {
                console.error("Failed to create start/stop menu:", chrome.runtime.lastError.message);
            }
        });

        addUrlMenuItem = chrome.contextMenus.create({
            id: "addUrlMenuItem",
            type: "normal",
            title: "Add this page",
            contexts: ["action"]
        }, () => {
            if (chrome.runtime.lastError) {
                console.error("Failed to create add page menu:", chrome.runtime.lastError.message);
            }
        });

        removeUrlMenuItem = chrome.contextMenus.create({
            id: "removeUrlMenuItem",
            type: "normal",
            title: "Remove this page",
            contexts: ["action"]
        }, () => {
            if (chrome.runtime.lastError) {
                console.error("Failed to create remove page menu:", chrome.runtime.lastError.message);
            }
        });

        chrome.contextMenus.create({
            id: "gotoMenuItem",
            type: "normal",
            title: "Goto Slides",
            contexts: ["action"]
        }, () => {
            if (chrome.runtime.lastError) {
                console.error("Failed to create slides menu:", chrome.runtime.lastError.message);
            }
        });

        // Add existing slides
        show.getSlides().forEach(slide => {
            slide._meta = show.onSlideAdded(slide);
        });
    });
}

// Context menu click handler
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    console.log("Context menu clicked:", info.menuItemId);
    try {
        switch (info.menuItemId) {
            case "startStopMenuItem":
                show.startStop();
                break;
            case "addUrlMenuItem":
                if (tab && tab.url && tab.url.startsWith('http')) {
                    show.addSlide({ url: tab.url });
                    await saveShow(show);
                    updateActiveUrl(tab.url);
                } else {
                    console.error("Invalid URL:", tab.url);
                }
                break;
            case "removeUrlMenuItem":
                if (tab && tab.url) {
                    show.removeSlideByUrl(tab.url);
                    await saveShow(show);
                    updateActiveUrl(tab.url);
                } else {
                    console.error("No valid tab or URL:", tab);
                }
                break;
            default:
                if (info.menuItemId.startsWith("slide-")) {
                    const url = show.getSlides().find(slide => `slide-${show.getSlides().indexOf(slide)}` === info.menuItemId)?.url;
                    if (url) {
                        show.gotoSlideByUrl(url);
                    } else {
                        console.error("Slide URL not found for menu:", info.menuItemId);
                    }
                }
                break;
        }
    } catch (error) {
        console.error(`Error handling menu ${info.menuItemId}:`, error);
    }
});

// Action click handler
chrome.action.onClicked.addListener(function() {
    console.log("Action icon clicked");
    show.startStop();
});

// Message listener
chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    switch (message.type) {
        case "goto":
            if (show) {
                var url = message.url;
                for (var i = 0; i < show.slides.length; i++) {
                    if (show.slides[i].url == url) {
                        show.goto(i);
                        break;
                    }
                }
            }
            sendResponse({ success: true });
            break;
        case "getSlides":
            (async function() {
                try {
                    if (!show) await loadShow();
                    sendResponse({
                        slides: show.getSlides(),
                        defaultSleep: show.defaultSleep,
                        autostart: show.autostart,
                        fullscreen: show.fullscreen
                    });
                } catch (e) {
                    console.error("getSlides failed", e);
                    sendResponse({ success: false, error: String(e) });
                }
            })();
            return true;
        case "putSlides":
            (async function() {
                try {
                    if (!show) await loadShow();
                    show.setSlides(message.slides);
                    show.defaultSleep = message.defaultSleep || 60;
                    show.autostart = message.autostart;
                    show.fullscreen = message.fullscreen;
                    await saveShow(show);
                    sendResponse({ success: true });
                } catch (e) {
                    console.error("putSlides failed", e);
                    sendResponse({ success: false, error: String(e) });
                }
            })();
            return true; // Keep the message channel open for async response
    }
    return false; // Default: no async response needed
});

// Active tab tracking
let activeTabId, activeUrl;

function updateActiveUrl(url) {
    activeUrl = url;
    var inRotation = show.findSlideByUrl(activeUrl);
    chrome.contextMenus.update(addUrlMenuItem, { enabled: !inRotation }, () => {
        if (chrome.runtime.lastError) {
            console.error("Failed to update add menu:", chrome.runtime.lastError.message);
        }
    });
    chrome.contextMenus.update(removeUrlMenuItem, { enabled: !!inRotation }, () => {
        if (chrome.runtime.lastError) {
            console.error("Failed to update remove menu:", chrome.runtime.lastError.message);
        }
    });
}

chrome.tabs.onActivated.addListener(async function(activeInfo) {
    activeTabId = activeInfo.tabId;
    activeUrl = null;
    const tab = await chrome.tabs.get(activeTabId);
    if (activeUrl == null) {
        updateActiveUrl(tab.url);
    }
});

chrome.tabs.onUpdated.addListener(function(tabId, changeInfo, tab) {
    if (tabId == activeTabId) {
        updateActiveUrl(tab.url);
    }
});

// Initialize
(async () => {
    await loadShow();
    await prepareIcons();
    chrome.runtime.onInstalled.addListener(() => {
        initContextMenus();
    });
    chrome.runtime.onStartup.addListener(() => {
        initContextMenus();
    });
    initContextMenus();
    if (show.autostart) show.startStop();
})();