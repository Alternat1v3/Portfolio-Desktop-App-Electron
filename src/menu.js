/**
 * Sends IPC call to window.close() and will also call app.close() after all processes end.
 * @function
 */
function close_app() {
    window.close();
}