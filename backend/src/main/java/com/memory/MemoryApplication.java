package com.memory;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class MemoryApplication {
    public static void main(String[] args) {
        // Lets the "system proxy" network setting follow the OS proxy (e.g. one set by Clash); must precede any networking
        if (System.getProperty("java.net.useSystemProxies") == null) {
            System.setProperty("java.net.useSystemProxies", "true");
        }
        SpringApplication.run(MemoryApplication.class, args);
    }
}
