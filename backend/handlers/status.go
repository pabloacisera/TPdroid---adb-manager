package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// GetStatus verifica si hay un dispositivo Android conectado y autorizado vía ADB.
// El frontend lo polea cada 2s durante Step 2 para auto-avanzar cuando se detecta conexión.
// Al encontrar un dispositivo en estado "device", cachea el serial via setSerial().
func (h *Handler) GetStatus(c *gin.Context) {
	devices, err := h.GetDevicesCached()
	if err != nil {
		c.JSON(http.StatusOK, gin.H{
			"connected":     false,
			"device_serial": nil,
		})
		return
	}
	for _, d := range devices {
		if d.State == "device" {
			h.setSerial(d.Serial)
			c.JSON(http.StatusOK, gin.H{
				"connected":     true,
				"device_serial": d.Serial,
			})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"connected":     false,
		"device_serial": nil,
	})
}
