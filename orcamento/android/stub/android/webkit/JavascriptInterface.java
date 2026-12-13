package android.webkit;
import java.lang.annotation.*;
/* Só para compilar: a anotação existe no Android 4.2+, o jar de referência é 4.1. */
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
public @interface JavascriptInterface {}
